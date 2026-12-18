import { FirebaseApp, getApps, initializeApp } from 'firebase/app';
import { Auth, getAuth } from 'firebase/auth';
import { doc, Firestore, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

// Instance secondaire isolée pour créer des comptes collaborateurs sans déconnecter l'administrateur
export function getSecondaryAuth(): Auth {
  const existingApp = getApps().find((a) => a.name === 'collaborator-provisioner');
  const secondaryApp: FirebaseApp = existingApp
    ? existingApp
    : initializeApp(firebaseConfig, 'collaborator-provisioner');
  return getAuth(secondaryApp);
}

export function getSecondaryDb(): Firestore {
  const existingApp = getApps().find((a) => a.name === 'collaborator-provisioner');
  const secondaryApp: FirebaseApp = existingApp
    ? existingApp
    : initializeApp(firebaseConfig, 'collaborator-provisioner');
  return getFirestore(secondaryApp, firebaseConfig.firestoreDatabaseId);
}

// Validation de connexion Firestore au démarrage
async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Configuration Firebase hors ligne : veuillez vérifier firebase-applet-config.json.');
    }
  }
}
void testConnection();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function formatReadableError(error: unknown, fallback = 'Une erreur est survenue.'): string {
  if (!(error instanceof Error) || !error.message) return fallback;
  const msg = error.message.trim();
  if (msg.startsWith('{') && msg.endsWith('}')) {
    try {
      const parsed = JSON.parse(msg) as { error?: string; path?: string };
      const raw = parsed.error || '';
      if (raw.toLowerCase().includes('insufficient permissions')) {
        return 'Enregistrement refusé par les règles de sécurité (droits insuffisants, exercice clôturé ou données invalides).';
      }
      if (raw.toLowerCase().includes('offline') || raw.toLowerCase().includes('unavailable')) {
        return 'Connexion à la base indisponible. Vérifiez votre réseau et réessayez.';
      }
      if (raw) return raw;
    } catch {
      // ignore JSON parse failure
    }
  }
  return msg;
}

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
