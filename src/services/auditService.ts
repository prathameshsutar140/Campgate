import { collection, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';

export async function recordAuditLog(params: {
  actorUid: string;
  actorRole: string;
  actorEmail?: string | null;
  action: string;
  targetCollection: string;
  targetId: string;
  details?: string;
  severity?: 'info' | 'warning' | 'security';
}): Promise<void> {
  const ref = doc(collection(db, 'auditLogs'));
  try {
    await setDoc(ref, {
      id: ref.id,
      actorUid: params.actorUid,
      actorRole: params.actorRole,
      actorEmail: params.actorEmail || null,
      action: params.action.slice(0, 120),
      targetCollection: params.targetCollection.slice(0, 64),
      targetId: params.targetId,
      details: params.details ? params.details.slice(0, 600) : null,
      severity: params.severity || 'info',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `auditLogs/${ref.id}`);
  }
}
