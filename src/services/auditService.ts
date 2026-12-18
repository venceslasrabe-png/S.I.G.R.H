import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  WriteBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { AuditAction, AuditEntry, UserRole } from '../types';

export interface AuditPayload {
  entrepriseId: string;
  acteurUid: string;
  acteurNom: string;
  acteurRole: UserRole;
  action: AuditAction;
  module: string;
  cibleId: string;
  cibleLabel: string;
  details?: string;
  avant?: string;
  apres?: string;
}

export function generateSafeId(prefix = 'id'): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

export function addAuditToBatch(batch: WriteBatch, payload: AuditPayload): void {
  const auditId = generateSafeId('aud');
  const ref = doc(db, 'entreprises', payload.entrepriseId, 'audit', auditId);
  batch.set(ref, {
    id: auditId,
    entrepriseId: payload.entrepriseId,
    acteurUid: payload.acteurUid,
    acteurNom: payload.acteurNom.slice(0, 120),
    acteurRole: payload.acteurRole,
    action: payload.action,
    module: payload.module.slice(0, 60),
    cibleId: payload.cibleId.slice(0, 128),
    cibleLabel: payload.cibleLabel.slice(0, 200),
    details: (payload.details || '').slice(0, 500),
    avant: (payload.avant || '').slice(0, 500),
    apres: (payload.apres || '').slice(0, 500),
    createdAt: serverTimestamp(),
  });
}

export async function logAuditAction(payload: AuditPayload): Promise<void> {
  const auditId = generateSafeId('aud');
  const path = `entreprises/${payload.entrepriseId}/audit/${auditId}`;
  try {
    await setDoc(doc(db, 'entreprises', payload.entrepriseId, 'audit', auditId), {
      id: auditId,
      entrepriseId: payload.entrepriseId,
      acteurUid: payload.acteurUid,
      acteurNom: payload.acteurNom.slice(0, 120),
      acteurRole: payload.acteurRole,
      action: payload.action,
      module: payload.module.slice(0, 60),
      cibleId: payload.cibleId.slice(0, 128),
      cibleLabel: payload.cibleLabel.slice(0, 200),
      details: (payload.details || '').slice(0, 500),
      avant: (payload.avant || '').slice(0, 500),
      apres: (payload.apres || '').slice(0, 500),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function listAuditEntries(entrepriseId: string, maxRows = 100): Promise<AuditEntry[]> {
  const path = `entreprises/${entrepriseId}/audit`;
  try {
    const q = query(
      collection(db, 'entreprises', entrepriseId, 'audit'),
      where('entrepriseId', '==', entrepriseId),
      limit(maxRows)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as AuditEntry)
      .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
