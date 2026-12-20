import {
  createUserWithEmailAndPassword,
  GoogleAuthProvider,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  Firestore,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  FIREBASE_PROJECT_ID,
  getSecondaryAuth,
  getSecondaryDb,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import { validateMontantFCFA } from '../lib/fcfa';
import {
  DEFAULT_PARAMETRES,
  Entreprise,
  EntrepriseParametres,
  UserDossier,
  UserRole,
  UtilisateurEntreprise,
} from '../types';
import { addAuditToBatch, generateSafeId } from './auditService';

export const PLATFORM_CREATOR_EMAIL = 'venceslasrabe@gmail.com';

export function isPlatformCreatorEmail(email?: string | null): boolean {
  return (email || '').trim().toLowerCase() === PLATFORM_CREATOR_EMAIL;
}

export interface SessionContext {
  utilisateur: UtilisateurEntreprise;
  entreprise: Entreprise;
}

export function translateAuthError(error: unknown): string {
  const code = (error as { code?: string })?.code || '';
  switch (code) {
    case 'auth/email-already-in-use':
      return 'Cette adresse e-mail est déjà associée à un compte existant.';
    case 'auth/invalid-email':
      return 'Le format de l’adresse e-mail est invalide.';
    case 'auth/weak-password':
      return 'Le mot de passe doit contenir au moins 6 caractères.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
      return 'Identifiants incorrects. Vérifiez votre e-mail et votre mot de passe.';
    case 'auth/too-many-requests':
      return 'Trop de tentatives infructueuses. Patientez quelques instants avant de réessayer.';
    case 'auth/network-request-failed':
      return 'Erreur réseau : vérifiez votre connexion Internet.';
    case 'auth/popup-closed-by-user':
      return 'La fenêtre de connexion Google a été fermée avant la fin de l’opération.';
    case 'auth/popup-blocked':
      return 'La fenêtre contextuelle Google a été bloquée par le navigateur. Autorisez les pop-ups pour ce site.';
    case 'auth/account-exists-with-different-credential':
      return 'Un compte existe déjà avec cette adresse e-mail via une autre méthode de connexion.';
    case 'auth/operation-not-allowed':
      return `Cette méthode de connexion doit être activée dans la console Firebase du projet (${FIREBASE_PROJECT_ID} → Authentication → Sign-in method).`;
    default:
      if (error instanceof Error && error.message) {
        return error.message;
      }
      return 'Une erreur d’authentification est survenue.';
  }
}

function makeCompanySlug(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 28);
  const suffix = Math.random().toString(36).slice(2, 8);
  return `ent_${base || 'pme'}_${suffix}`;
}

export async function loadUserSession(uid: string): Promise<SessionContext | null> {
  const userLookupPath = `users/${uid}`;
  let lookupSnap;
  try {
    lookupSnap = await getDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userLookupPath);
  }

  if (!lookupSnap.exists()) {
    return null;
  }

  const lookupData = lookupSnap.data() as UtilisateurEntreprise;
  if (!lookupData.actif) {
    await signOut(auth);
    throw new Error('Votre compte a été désactivé par l’administrateur de votre entreprise.');
  }

  const entrepriseId = lookupData.entrepriseId;
  const memberPath = `entreprises/${entrepriseId}/utilisateurs/${uid}`;
  const entPath = `entreprises/${entrepriseId}`;

  let memberSnap;
  let entSnap;
  try {
    [memberSnap, entSnap] = await Promise.all([
      getDoc(doc(db, 'entreprises', entrepriseId, 'utilisateurs', uid)),
      getDoc(doc(db, 'entreprises', entrepriseId)),
    ]);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, memberPath);
  }

  if (!memberSnap.exists() || !entSnap.exists()) {
    await signOut(auth);
    throw new Error('Espace entreprise introuvable ou accès révoqué.');
  }

  const utilisateur = memberSnap.data() as UtilisateurEntreprise;
  if (!utilisateur.actif) {
    await signOut(auth);
    throw new Error('Votre compte a été désactivé par l’administrateur de votre entreprise.');
  }

  const entreprise = entSnap.data() as Entreprise;

  // Auto-enregistrement non bloquant dans l'index multi-dossiers de l'utilisateur
  try {
    const dossierRef = doc(db, 'users', uid, 'dossiers', entreprise.id);
    const dossierSnap = await getDoc(dossierRef);
    const now = serverTimestamp();
    if (!dossierSnap.exists()) {
      await setDoc(dossierRef, {
        entrepriseId: entreprise.id,
        entrepriseNom: entreprise.nom,
        role: utilisateur.role,
        creeParUid: uid,
        creeParNom: utilisateur.nom,
        modifieParUid: uid,
        modifieParNom: utilisateur.nom,
        createdAt: now,
        updatedAt: now,
      });
    } else {
      const existingDossier = dossierSnap.data() as UserDossier;
      if (existingDossier.entrepriseNom !== entreprise.nom || existingDossier.role !== utilisateur.role) {
        await updateDoc(dossierRef, {
          entrepriseNom: entreprise.nom,
          role: utilisateur.role,
          modifieParUid: uid,
          modifieParNom: utilisateur.nom,
          updatedAt: now,
        });
      }
    }
  } catch {
    // Tolérant : ne jamais bloquer la connexion sur l'index secondaire
  }

  return {
    utilisateur,
    entreprise,
  };
}

export async function listUserDossiers(uid: string): Promise<UserDossier[]> {
  const path = `users/${uid}/dossiers`;
  try {
    const q = query(collection(db, 'users', uid, 'dossiers'), limit(50));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as UserDossier)
      .sort((a, b) => a.entrepriseNom.localeCompare(b.entrepriseNom, 'fr'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function switchActiveDossier(
  uid: string,
  targetEntrepriseId: string
): Promise<SessionContext> {
  const memberPath = `entreprises/${targetEntrepriseId}/utilisateurs/${uid}`;
  let memberSnap;
  try {
    memberSnap = await getDoc(doc(db, 'entreprises', targetEntrepriseId, 'utilisateurs', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, memberPath);
  }
  if (!memberSnap.exists()) {
    throw new Error('Vous n’avez pas accès à ce dossier entreprise.');
  }
  const member = memberSnap.data() as UtilisateurEntreprise;
  if (!member.actif) {
    throw new Error('Votre accès à ce dossier a été désactivé.');
  }
  try {
    await updateDoc(doc(db, 'users', uid), {
      entrepriseId: targetEntrepriseId,
      role: member.role,
      nom: member.nom,
      actif: true,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
  const nextSession = await loadUserSession(uid);
  if (!nextSession) {
    throw new Error('Impossible de charger le dossier sélectionné.');
  }
  return nextSession;
}

export async function loginWithEmail(email: string, password: string): Promise<SessionContext | null> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  const session = await loadUserSession(cred.user.uid);
  if (!session) {
    if (isPlatformCreatorEmail(cred.user.email)) {
      return null;
    }
    await signOut(auth);
    throw new Error('Aucun espace entreprise associé à ce compte.');
  }
  return session;
}

export async function loginWithGoogle(): Promise<SessionContext | null> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  const cred = await signInWithPopup(auth, provider);
  const session = await loadUserSession(cred.user.uid);
  if (!session) {
    if (isPlatformCreatorEmail(cred.user.email)) {
      return null;
    }
    await signOut(auth);
    throw new Error(
      'Aucun espace entreprise associé à ce compte. Demandez votre accès à votre administrateur.'
    );
  }
  return session;
}

export async function resendVerificationEmail(): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Aucun compte connecté.');
  }
  await sendEmailVerification(auth.currentUser);
}

export interface RegisterCompanyInput {
  targetMode: 'self' | 'client';
  entrepriseNom: string;
  secteur: string;
  telephone: string;
  adminNom: string;
  email?: string;
  password?: string;
  includeDemoData: boolean;
}

export interface RegisterCompanyResult {
  session: SessionContext | null;
  entrepriseId: string;
  entrepriseNom: string;
  adminEmail: string;
}

export async function registerCompanyAsCreator(
  input: RegisterCompanyInput
): Promise<RegisterCompanyResult> {
  const currentUser = auth.currentUser;
  if (!currentUser || !isPlatformCreatorEmail(currentUser.email)) {
    throw new Error(
      `Seul le compte créateur (${PLATFORM_CREATOR_EMAIL}) est autorisé à créer une entreprise.`
    );
  }
  if (!currentUser.emailVerified) {
    throw new Error(
      'Veuillez vous connecter via Google (vérification immédiate) ou valider votre adresse e-mail avant de créer une entreprise.'
    );
  }

  const adminNom = input.adminNom.trim();
  const entrepriseNom = input.entrepriseNom.trim();
  const entrepriseId = makeCompanySlug(entrepriseNom);
  const now = serverTimestamp();

  let targetUid = currentUser.uid;
  let targetEmail = PLATFORM_CREATOR_EMAIL;
  let batch2Db: Firestore = db;
  let createdWithSecondary = false;

  if (input.targetMode === 'client') {
    const cleanClientEmail = (input.email || '').trim().toLowerCase();
    const clientPassword = input.password || '';
    if (!cleanClientEmail.includes('@')) {
      throw new Error('Veuillez saisir une adresse e-mail valide pour l’administrateur.');
    }
    if (clientPassword.length < 6) {
      throw new Error('Le mot de passe provisoire doit comporter au moins 6 caractères.');
    }
    const secondaryAuth = getSecondaryAuth();
    const cred = await createUserWithEmailAndPassword(secondaryAuth, cleanClientEmail, clientPassword);
    targetUid = cred.user.uid;
    targetEmail = cleanClientEmail;
    createdWithSecondary = true;
    try {
      await updateProfile(cred.user, { displayName: adminNom });
    } catch {
      // Non bloquant
    }
    batch2Db = getSecondaryDb();
  } else if (!currentUser.displayName && adminNom) {
    try {
      await updateProfile(currentUser, { displayName: adminNom });
    } catch {
      // Non bloquant
    }
  }

  const entrepriseDoc: Omit<Entreprise, 'createdAt' | 'updatedAt'> & {
    createdAt: ReturnType<typeof serverTimestamp>;
    updatedAt: ReturnType<typeof serverTimestamp>;
  } = {
    id: entrepriseId,
    nom: entrepriseNom,
    secteur: input.secteur.trim(),
    adresse: '',
    telephone: input.telephone.trim(),
    email: targetEmail,
    ifu: '',
    rccm: '',
    devise: 'FCFA',
    ownerId: targetUid,
    ownerEmail: targetEmail,
    parametres: DEFAULT_PARAMETRES,
    createdAt: now,
    updatedAt: now,
  };

  const userPayload = {
    uid: targetUid,
    entrepriseId,
    role: 'admin' as UserRole,
    nom: adminNom,
    email: targetEmail,
    actif: true,
    createdAt: now,
    updatedAt: now,
  };

  const batch1 = writeBatch(db);
  batch1.set(doc(db, 'entreprises', entrepriseId), entrepriseDoc);
  batch1.set(doc(db, 'entreprises', entrepriseId, 'utilisateurs', targetUid), userPayload);
  batch1.set(doc(db, 'users', targetUid), userPayload);

  try {
    await batch1.commit();
  } catch (error) {
    if (createdWithSecondary) {
      await signOut(getSecondaryAuth()).catch(() => {});
    }
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}`);
  }

  // Lot 2 : audit initial + indexation multi-dossiers + données de démonstration facultatives
  const batch2 = writeBatch(batch2Db);
  batch2.set(doc(batch2Db, 'users', targetUid, 'dossiers', entrepriseId), {
    entrepriseId,
    entrepriseNom,
    role: 'admin' as UserRole,
    creeParUid: targetUid,
    creeParNom: adminNom,
    modifieParUid: targetUid,
    modifieParNom: adminNom,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  const auditId = generateSafeId('aud');
  batch2.set(doc(batch2Db, 'entreprises', entrepriseId, 'audit', auditId), {
    id: auditId,
    entrepriseId,
    acteurUid: targetUid,
    acteurNom: adminNom,
    acteurRole: 'admin',
    action: 'CREATION',
    module: 'Entreprise',
    cibleId: entrepriseId,
    cibleLabel: entrepriseNom,
    details: 'Création initiale de l’espace entreprise et du compte administrateur.',
    createdAt: serverTimestamp(),
  });

  if (input.includeDemoData) {
    const demoEmployees = [
      {
        matricule: 'MAT-001',
        nom: 'Mensah',
        prenoms: 'Koffi Éric',
        sexe: 'M' as const,
        poste: 'Chef Comptable',
        departement: 'Finance & Comptabilité',
        typeContrat: 'CDI' as const,
        dateEmbauche: '2022-03-01',
        statut: 'Actif' as const,
        telephone: '+225 07 45 12 89 01',
        email: 'k.mensah@entreprise.example',
        salaireBase: 480000,
        indemniteLogement: 75000,
        indemniteTransport: 35000,
        primeFonction: 50000,
        modePaiement: 'Virement' as const,
      },
      {
        matricule: 'MAT-002',
        nom: 'Diallo',
        prenoms: 'Aïssatou',
        sexe: 'F' as const,
        poste: 'Responsable Commerciale',
        departement: 'Commercial',
        typeContrat: 'CDI' as const,
        dateEmbauche: '2023-01-15',
        statut: 'Actif' as const,
        telephone: '+221 77 320 44 10',
        email: 'a.diallo@entreprise.example',
        salaireBase: 420000,
        indemniteLogement: 50000,
        indemniteTransport: 40000,
        primeFonction: 45000,
        modePaiement: 'Virement' as const,
      },
      {
        matricule: 'MAT-003',
        nom: 'Traoré',
        prenoms: 'Mamadou',
        sexe: 'M' as const,
        poste: 'Technicien de Maintenance',
        departement: 'Technique & Production',
        typeContrat: 'CDI' as const,
        dateEmbauche: '2021-09-10',
        statut: 'Actif' as const,
        telephone: '+226 70 18 92 34',
        email: 'm.traore@entreprise.example',
        salaireBase: 260000,
        indemniteLogement: 30000,
        indemniteTransport: 25000,
        primeFonction: 15000,
        modePaiement: 'Mobile Money' as const,
      },
      {
        matricule: 'MAT-004',
        nom: 'Ndiaye',
        prenoms: 'Clarisse',
        sexe: 'F' as const,
        poste: 'Assistante Administrative',
        departement: 'Administration & RH',
        typeContrat: 'CDD' as const,
        dateEmbauche: '2025-04-01',
        statut: 'En congé' as const,
        telephone: '+221 76 512 08 77',
        email: 'c.ndiaye@entreprise.example',
        salaireBase: 195000,
        indemniteLogement: 20000,
        indemniteTransport: 25000,
        primeFonction: 0,
        modePaiement: 'Mobile Money' as const,
      },
      {
        matricule: 'MAT-005',
        nom: 'Ouédraogo',
        prenoms: 'Jean-Baptiste',
        sexe: 'M' as const,
        poste: 'Chauffeur Livreur',
        departement: 'Logistique',
        typeContrat: 'CDI' as const,
        dateEmbauche: '2024-02-12',
        statut: 'Actif' as const,
        telephone: '+226 76 41 09 55',
        email: 'jb.ouedraogo@entreprise.example',
        salaireBase: 165000,
        indemniteLogement: 15000,
        indemniteTransport: 20000,
        primeFonction: 10000,
        modePaiement: 'Espèces' as const,
      },
    ];

    const demoDeptSet = new Map<string, string>();
    demoEmployees.forEach((emp) => {
      if (!demoDeptSet.has(emp.departement)) {
        demoDeptSet.set(emp.departement, generateSafeId('dep'));
      }
    });
    demoDeptSet.forEach((deptId, deptNom) => {
      batch2.set(doc(batch2Db, 'entreprises', entrepriseId, 'departements', deptId), {
        id: deptId,
        entrepriseId,
        nom: deptNom,
        code: '',
        description: '',
        createdAt: now,
        updatedAt: now,
      });
    });

    for (const emp of demoEmployees) {
      const salId = generateSafeId('sal');
      batch2.set(doc(batch2Db, 'entreprises', entrepriseId, 'salaries', salId), {
        id: salId,
        entrepriseId,
        matricule: emp.matricule,
        nom: emp.nom,
        prenoms: emp.prenoms,
        sexe: emp.sexe,
        nationalite: 'Sénégalaise / UEMOA',
        situationMatrimoniale: 'Célibataire',
        nombreEnfants: 0,
        poste: emp.poste,
        departement: emp.departement,
        typeContrat: emp.typeContrat,
        dateEmbauche: emp.dateEmbauche,
        statut: emp.statut,
        telephone: emp.telephone,
        email: emp.email,
        createdAt: now,
        updatedAt: now,
      });
      batch2.set(doc(batch2Db, 'entreprises', entrepriseId, 'salaries_remuneration', salId), {
        salarieId: salId,
        entrepriseId,
        salaireBase: emp.salaireBase,
        indemniteLogement: emp.indemniteLogement,
        indemniteTransport: emp.indemniteTransport,
        primeFonction: emp.primeFonction,
        modePaiement: emp.modePaiement,
        devise: 'FCFA',
        createdAt: now,
        updatedAt: now,
      });
      batch2.set(doc(batch2Db, 'entreprises', entrepriseId, 'annuaire_guerite', salId), {
        salarieId: salId,
        entrepriseId,
        matricule: emp.matricule,
        nomComplet: `${emp.prenoms} ${emp.nom}`,
        poste: emp.poste,
        departement: emp.departement,
        statut: emp.statut,
        updatedAt: now,
      });
    }
  }

  try {
    await batch2.commit();
  } catch (error) {
    if (createdWithSecondary) {
      await signOut(getSecondaryAuth()).catch(() => {});
    }
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${entrepriseId}/audit`);
  }

  if (createdWithSecondary) {
    await signOut(getSecondaryAuth()).catch(() => {});
    return {
      session: null,
      entrepriseId,
      entrepriseNom,
      adminEmail: targetEmail,
    };
  }

  const session = await loadUserSession(targetUid);
  if (!session) {
    throw new Error('Impossible de charger l’espace entreprise nouvellement créé.');
  }
  return {
    session,
    entrepriseId,
    entrepriseNom,
    adminEmail: targetEmail,
  };
}

export async function logoutUser(): Promise<void> {
  await signOut(auth);
}

export async function sendPasswordReset(email: string): Promise<void> {
  const cleanEmail = email.trim();
  if (!cleanEmail) {
    throw new Error('Veuillez saisir votre adresse e-mail.');
  }
  await sendPasswordResetEmail(auth, cleanEmail);
}

export async function listCollaborateurs(entrepriseId: string): Promise<UtilisateurEntreprise[]> {
  const path = `entreprises/${entrepriseId}/utilisateurs`;
  try {
    const q = query(
      collection(db, 'entreprises', entrepriseId, 'utilisateurs'),
      where('entrepriseId', '==', entrepriseId),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as UtilisateurEntreprise)
      .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createCollaboratorAccount(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  nom: string;
  email: string;
  password: string;
  role: UserRole;
}): Promise<UtilisateurEntreprise> {
  const secondaryAuth = getSecondaryAuth();
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanNom = params.nom.trim();

  const cred = await createUserWithEmailAndPassword(secondaryAuth, cleanEmail, params.password);
  const newUid = cred.user.uid;
  try {
    await updateProfile(cred.user, { displayName: cleanNom });
  } catch {
    // non bloquant
  }
  await signOut(secondaryAuth);

  const now = serverTimestamp();
  const payload = {
    uid: newUid,
    entrepriseId: params.entrepriseId,
    role: params.role,
    nom: cleanNom,
    email: cleanEmail,
    actif: true,
    createdAt: now,
    updatedAt: now,
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'users', newUid), payload);
  batch.set(doc(db, 'entreprises', params.entrepriseId, 'utilisateurs', newUid), payload);
  addAuditToBatch(batch, {
    entrepriseId: params.entrepriseId,
    acteurUid: params.actor.uid,
    acteurNom: params.actor.nom,
    acteurRole: params.actor.role,
    action: 'CREATION',
    module: 'Utilisateurs',
    cibleId: newUid,
    cibleLabel: `${cleanNom} (${cleanEmail})`,
    details: `Attribution du rôle ${params.role}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `entreprises/${params.entrepriseId}/utilisateurs/${newUid}`);
  }

  return {
    uid: newUid,
    entrepriseId: params.entrepriseId,
    role: params.role,
    nom: cleanNom,
    email: cleanEmail,
    actif: true,
  };
}

export async function updateCollaboratorAccess(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  target: UtilisateurEntreprise;
  role: UserRole;
  nom: string;
  actif: boolean;
}): Promise<void> {
  const cleanNom = params.nom.trim();
  const now = serverTimestamp();

  const batch = writeBatch(db);
  batch.update(doc(db, 'users', params.target.uid), {
    role: params.role,
    nom: cleanNom,
    actif: params.actif,
    updatedAt: now,
  });
  batch.update(doc(db, 'entreprises', params.entrepriseId, 'utilisateurs', params.target.uid), {
    role: params.role,
    nom: cleanNom,
    actif: params.actif,
    updatedAt: now,
  });

  const action =
    params.target.actif !== params.actif
      ? params.actif
        ? 'ACTIVATION'
        : 'DESACTIVATION'
      : 'MODIFICATION';

  addAuditToBatch(batch, {
    entrepriseId: params.entrepriseId,
    acteurUid: params.actor.uid,
    acteurNom: params.actor.nom,
    acteurRole: params.actor.role,
    action,
    module: 'Utilisateurs',
    cibleId: params.target.uid,
    cibleLabel: `${cleanNom} (${params.target.email})`,
    details: `Rôle : ${params.role} · Statut : ${params.actif ? 'Actif' : 'Désactivé'}`,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `entreprises/${params.entrepriseId}/utilisateurs/${params.target.uid}`
    );
  }
}

export async function updateEntrepriseProfile(params: {
  entrepriseId: string;
  actor: UtilisateurEntreprise;
  updates: {
    nom: string;
    secteur: string;
    adresse: string;
    telephone: string;
    email: string;
    ifu: string;
    rccm: string;
    capitalSocial?: string;
    banqueNom?: string;
    ribIban?: string;
    conditionsPaiementDefaut?: string;
    logoDataUrl?: string;
    parametres: EntrepriseParametres;
  };
}): Promise<void> {
  const plafondCheck = validateMontantFCFA(params.updates.parametres.plafondCnss, { allowZero: true });
  if (!plafondCheck.valid) {
    throw new Error(`Plafond CNSS : ${plafondCheck.error}`);
  }
  const validatedBareme = params.updates.parametres.baremeIrpp.map((t, idx) => {
    const minCheck = validateMontantFCFA(t.min, { allowZero: true });
    if (!minCheck.valid) {
      throw new Error(`Tranche ITS ${idx + 1} (Min) : ${minCheck.error}`);
    }
    const maxCheck = validateMontantFCFA(t.max, { allowZero: true });
    if (!maxCheck.valid) {
      throw new Error(`Tranche ITS ${idx + 1} (Max) : ${maxCheck.error}`);
    }
    const nextT = { ...t, min: minCheck.value, max: maxCheck.value };
    if (t.forfait !== undefined) {
      const fCheck = validateMontantFCFA(t.forfait, { allowZero: true });
      if (!fCheck.valid) {
        throw new Error(`Tranche ITS ${idx + 1} (Forfait) : ${fCheck.error}`);
      }
      nextT.forfait = fCheck.value;
    }
    return nextT;
  });

  const now = serverTimestamp();
  const batch = writeBatch(db);
  const updatePayload: Record<string, unknown> = {
    nom: params.updates.nom.trim(),
    secteur: params.updates.secteur.trim(),
    adresse: params.updates.adresse.trim(),
    telephone: params.updates.telephone.trim(),
    email: params.updates.email.trim(),
    ifu: params.updates.ifu.trim(),
    rccm: params.updates.rccm.trim(),
    capitalSocial: (params.updates.capitalSocial || '').trim(),
    banqueNom: (params.updates.banqueNom || '').trim(),
    ribIban: (params.updates.ribIban || '').trim(),
    conditionsPaiementDefaut: (params.updates.conditionsPaiementDefaut || 'comptant').trim(),
    parametres: {
      ...params.updates.parametres,
      plafondCnss: plafondCheck.value,
      baremeIrpp: validatedBareme,
    },
    updatedAt: now,
  };
  if (params.updates.logoDataUrl !== undefined) {
    updatePayload.logoDataUrl = params.updates.logoDataUrl;
  }

  batch.update(doc(db, 'entreprises', params.entrepriseId), updatePayload);

  addAuditToBatch(batch, {
    entrepriseId: params.entrepriseId,
    acteurUid: params.actor.uid,
    acteurNom: params.actor.nom,
    acteurRole: params.actor.role,
    action: 'MODIFICATION',
    module: 'Paramètres',
    cibleId: params.entrepriseId,
    cibleLabel: params.updates.nom.trim(),
    details: 'Mise à jour des informations, du logo et des paramètres entreprise.',
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `entreprises/${params.entrepriseId}`);
  }
}

// -----------------------------------------------------------------------------
// Administration créateur plateforme : liste & suppression complète d'entreprise
// -----------------------------------------------------------------------------
export const ENTREPRISE_SUBCOLLECTIONS = [
  'utilisateurs',
  'audit',
  'salaries',
  'salaries_remuneration',
  'annuaire_guerite',
  'departements',
  'conges',
  'formations',
  'evaluations',
  'presences',
  'candidatures',
  'paies',
  'tiers',
  'factures_tiers',
  'ecritures',
  'exercices',
  'comptes_comptables',
  'journaux',
  'ecritures_comptables',
  'documents_commerciaux',
  'compteurs_compta',
  'relances_clients',
  'articles_stock',
  'articles_stock_valorisation',
  'mouvements_stock',
  'mouvements_stock_valorisation',
  'inventaires_stock',
  'demandes_prix_achat',
  'parametres_stock',
  'guerite',
] as const;

export async function listAllEntreprisesForCreator(): Promise<Entreprise[]> {
  const currentUser = auth.currentUser;
  if (!currentUser || !isPlatformCreatorEmail(currentUser.email)) {
    throw new Error('Action réservée exclusivement au créateur de la plateforme.');
  }
  if (!currentUser.emailVerified) {
    throw new Error('Veuillez vérifier votre adresse e-mail (connexion Google ou lien e-mail) pour gérer les entreprises.');
  }
  const path = 'entreprises';
  try {
    const q = query(collection(db, 'entreprises'), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as Entreprise)
      .sort((a, b) => (a.nom || '').localeCompare(b.nom || '', 'fr'));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

async function purgeSubcollectionDocs(entrepriseId: string, subcol: string): Promise<number> {
  const colRef = collection(db, 'entreprises', entrepriseId, subcol);
  let totalDeleted = 0;
  while (true) {
    const snap = await getDocs(query(colRef, limit(400)));
    if (snap.empty) break;
    for (let i = 0; i < snap.docs.length; i += 200) {
      const chunk = snap.docs.slice(i, i + 200);
      const batch = writeBatch(db);
      for (const d of chunk) {
        batch.delete(d.ref);
      }
      await batch.commit();
      totalDeleted += chunk.length;
    }
    if (snap.size < 400) break;
  }
  return totalDeleted;
}

export async function deleteEntrepriseAccountAsCreator(params: {
  entreprise: Entreprise;
  confirmText: string;
}): Promise<{
  deletedDocsCount: number;
  switchedToDossier: boolean;
  affectedCurrentSession: boolean;
  nextSession: SessionContext | null;
}> {
  const currentUser = auth.currentUser;
  if (!currentUser || !isPlatformCreatorEmail(currentUser.email)) {
    throw new Error('Action refusée : seul le créateur de la plateforme peut supprimer un compte entreprise.');
  }
  if (!currentUser.emailVerified) {
    throw new Error('Veuillez vérifier votre adresse e-mail (connexion Google ou lien e-mail) avant de supprimer une entreprise.');
  }

  const { entreprise, confirmText } = params;
  if (confirmText.trim() !== entreprise.nom.trim()) {
    throw new Error(`Veuillez saisir exactement « ${entreprise.nom.trim()} » pour confirmer la suppression.`);
  }

  const entrepriseId = entreprise.id;
  const memberUids = new Set<string>();
  memberUids.add(currentUser.uid);
  if (entreprise.ownerId) {
    memberUids.add(entreprise.ownerId);
  }

  // 1. Collecter les UIDs des utilisateurs rattachés avant la purge
  try {
    const usersSnap = await getDocs(
      query(collection(db, 'entreprises', entrepriseId, 'utilisateurs'), limit(500))
    );
    usersSnap.docs.forEach((d) => memberUids.add(d.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `entreprises/${entrepriseId}/utilisateurs`);
  }

  // 2. Purger toutes les sous-collections Firestore de l'entreprise
  let deletedDocsCount = 0;
  for (const subcol of ENTREPRISE_SUBCOLLECTIONS) {
    try {
      deletedDocsCount += await purgeSubcollectionDocs(entrepriseId, subcol);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `entreprises/${entrepriseId}/${subcol}`);
    }
  }

  // 3. Nettoyer l'index multi-dossiers des membres pour cette entreprise
  for (const uid of memberUids) {
    try {
      await deleteDoc(doc(db, 'users', uid, 'dossiers', entrepriseId));
    } catch {
      // Non bloquant si le dossier n'existait pas
    }
  }

  // 4. Supprimer le document racine de l'entreprise
  try {
    await deleteDoc(doc(db, 'entreprises', entrepriseId));
    deletedDocsCount += 1;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `entreprises/${entrepriseId}`);
  }

  // 5. Supprimer le document de routage /users/{uid} des membres tiers pointant vers cette entreprise
  for (const uid of memberUids) {
    if (uid === currentUser.uid) continue;
    try {
      const uRef = doc(db, 'users', uid);
      const uSnap = await getDoc(uRef);
      if (uSnap.exists() && (uSnap.data() as UtilisateurEntreprise).entrepriseId === entrepriseId) {
        await deleteDoc(uRef);
      }
    } catch {
      // Non bloquant si le routage n'existe déjà plus
    }
  }

  // 6. Gérer le basculement si le créateur vient de supprimer son entreprise active
  let affectedCurrentSession = false;
  let switchedToDossier = false;
  let nextSession: SessionContext | null = null;
  try {
    const creatorUserRef = doc(db, 'users', currentUser.uid);
    const creatorSnap = await getDoc(creatorUserRef);
    if (
      creatorSnap.exists() &&
      (creatorSnap.data() as UtilisateurEntreprise).entrepriseId === entrepriseId
    ) {
      affectedCurrentSession = true;
      const dossiersSnap = await getDocs(query(collection(db, 'users', currentUser.uid, 'dossiers'), limit(20)));
      const remaining = dossiersSnap.docs
        .map((d) => d.data() as UserDossier)
        .filter((d) => d.entrepriseId !== entrepriseId);

      if (remaining.length > 0) {
        nextSession = await switchActiveDossier(currentUser.uid, remaining[0].entrepriseId);
        switchedToDossier = true;
      } else {
        await deleteDoc(creatorUserRef);
        nextSession = null;
      }
    }
  } catch {
    // Non bloquant : l'entreprise est déjà supprimée
  }

  return {
    deletedDocsCount,
    switchedToDossier,
    affectedCurrentSession,
    nextSession,
  };
}

