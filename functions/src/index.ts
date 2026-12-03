import * as crypto from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { z } from 'zod';

const app = initializeApp();
const databaseId = process.env.FIRESTORE_DATABASE_ID || '(default)';
const db = databaseId === '(default)' ? getFirestore(app) : getFirestore(app, databaseId);
const auth = getAuth(app);
const messaging = getMessaging(app);

const VALID_ROLES = [
  'super_admin',
  'hod',
  'class_teacher',
  'student',
  'guardian',
  'security_guard',
] as const;

type Role = (typeof VALID_ROLES)[number];

function getQrSigningSecret(): string {
  const secret = process.env.QR_SIGNING_SECRET;
  if (!secret || secret.length < 32) {
    throw new HttpsError(
      'failed-precondition',
      'Server QR signing secret is not configured.'
    );
  }
  return secret;
}

function hashToken(rawToken: string, secret?: string): string {
  if (secret) {
    return crypto.createHmac('sha256', secret).update(rawToken).digest('hex');
  }
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

async function requireRole(
  callerUid: string | undefined,
  callerClaims: Record<string, unknown> | undefined,
  allowedRoles: Role[]
): Promise<{ uid: string; role: Role; fullName: string; email: string }> {
  if (!callerUid) {
    throw new HttpsError('unauthenticated', 'Authentication required.');
  }
  const userSnap = await db.collection('users').doc(callerUid).get();
  if (!userSnap.exists) {
    throw new HttpsError('permission-denied', 'User profile not found.');
  }
  const userData = userSnap.data()!;
  const claimRole = callerClaims?.role as Role | undefined;
  const effectiveRole = (claimRole || userData.role) as Role;
  if (userData.status !== 'active' || !allowedRoles.includes(effectiveRole)) {
    throw new HttpsError('permission-denied', 'Insufficient role permissions.');
  }
  return {
    uid: callerUid,
    role: effectiveRole,
    fullName: String(userData.fullName || 'CampusGate User'),
    email: String(userData.email || ''),
  };
}

async function dispatchNotification(params: {
  recipientUid?: string | null;
  recipientEmail?: string | null;
  recipientRole: Role;
  passId?: string | null;
  eventType: string;
  title: string;
  body: string;
}) {
  const notifRef = db.collection('notifications').doc();
  const now = FieldValue.serverTimestamp();
  await notifRef.set({
    id: notifRef.id,
    recipientUid: params.recipientUid || null,
    recipientEmail: params.recipientEmail || null,
    recipientRole: params.recipientRole,
    passId: params.passId || null,
    eventType: params.eventType,
    title: params.title,
    body: params.body,
    read: false,
    createdAt: now,
  });

  if (params.recipientUid) {
    const userSnap = await db.collection('users').doc(params.recipientUid).get();
    const tokens = (userSnap.data()?.fcmTokens as string[] | undefined) || [];
    if (tokens.length > 0) {
      try {
        const res = await messaging.sendEachForMulticast({
          tokens,
          notification: { title: params.title, body: params.body },
          data: {
            eventType: params.eventType,
            passId: params.passId || '',
          },
        });
        const deliveryRef = db.collection('notificationDeliveries').doc();
        await deliveryRef.set({
          id: deliveryRef.id,
          notificationId: notifRef.id,
          recipientUid: params.recipientUid,
          channel: 'fcm_web_push',
          status: res.successCount > 0 ? 'delivered' : 'failed',
          providerMessage: `success=${res.successCount},failure=${res.failureCount}`,
          createdAt: now,
        });
      } catch (err) {
        const deliveryRef = db.collection('notificationDeliveries').doc();
        await deliveryRef.set({
          id: deliveryRef.id,
          notificationId: notifRef.id,
          recipientUid: params.recipientUid,
          channel: 'fcm_web_push',
          status: 'failed',
          providerMessage: err instanceof Error ? err.message.slice(0, 200) : 'FCM send error',
          createdAt: now,
        });
      }
    }
  }
}

export const setUserRoleClaims = onCall(async (request) => {
  const caller = await requireRole(request.auth?.uid, request.auth?.token, ['super_admin']);
  const schema = z.object({
    targetUid: z.string().min(1).max(128),
    role: z.enum(VALID_ROLES),
    status: z.enum(['active', 'suspended']).default('active'),
  });
  const input = schema.parse(request.data);

  await auth.setCustomUserClaims(input.targetUid, {
    role: input.role,
    branchCode: 'CO',
  });
  await db.collection('users').doc(input.targetUid).update({
    role: input.role,
    status: input.status,
    updatedAt: FieldValue.serverTimestamp(),
  });
  const logRef = db.collection('auditLogs').doc();
  await logRef.set({
    id: logRef.id,
    actorUid: caller.uid,
    actorRole: caller.role,
    actorEmail: caller.email,
    action: 'SET_USER_ROLE_CLAIMS',
    targetCollection: 'users',
    targetId: input.targetUid,
    details: `Assigned role=${input.role}, status=${input.status}`,
    severity: 'security',
    createdAt: FieldValue.serverTimestamp(),
  });
  return { ok: true };
});

export const createStudentWithInvitation = onCall(async (request) => {
  const caller = await requireRole(request.auth?.uid, request.auth?.token, [
    'super_admin',
    'hod',
    'class_teacher',
  ]);
  const schema = z.object({
    fullName: z.string().min(2).max(120),
    email: z.string().email().max(160),
    phone: z.string().min(7).max(24),
    rollNumber: z.string().min(1).max(32),
    enrollmentNo: z.string().min(2).max(40),
    semesterNumber: z.number().int().min(1).max(6),
    divisionName: z.enum(['A', 'B']),
    academicYearId: z.string().min(1).max(128),
    guardianName: z.string().min(2).max(120),
    guardianEmail: z.string().email().max(160),
    guardianPhone: z.string().min(7).max(24),
    guardianRelation: z.enum(['Father', 'Mother', 'Guardian']),
  });
  const data = schema.parse(request.data);

  const dupRoll = await db
    .collection('students')
    .where('rollNumber', '==', data.rollNumber)
    .where('academicYearId', '==', data.academicYearId)
    .limit(1)
    .get();
  if (!dupRoll.empty) {
    throw new HttpsError('already-exists', `Duplicate roll number ${data.rollNumber}`);
  }

  const rawInviteToken = crypto.randomBytes(24).toString('hex');
  const tokenHash = hashToken(rawInviteToken);
  const now = FieldValue.serverTimestamp();
  const expiresAt = Timestamp.fromMillis(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const studentRef = db.collection('students').doc();
  const guardianRef = db.collection('guardians').doc();
  const linkRef = db.collection('studentGuardians').doc();
  const inviteRef = db.collection('invitations').doc();

  await db.runTransaction(async (tx) => {
    tx.set(guardianRef, {
      id: guardianRef.id,
      uid: null,
      fullName: data.guardianName,
      email: data.guardianEmail.toLowerCase(),
      phone: data.guardianPhone,
      relation: data.guardianRelation,
      activationStatus: 'invited',
      createdByUid: caller.uid,
      createdAt: now,
      updatedAt: now,
    });
    tx.set(studentRef, {
      id: studentRef.id,
      uid: null,
      institutionId: 'ses_polytechnic_solapur',
      branchId: 'branch_co',
      branchCode: 'CO',
      academicYearId: data.academicYearId,
      semesterNumber: data.semesterNumber,
      divisionName: data.divisionName,
      rollNumber: data.rollNumber,
      enrollmentNo: data.enrollmentNo,
      fullName: data.fullName,
      email: data.email.toLowerCase(),
      phone: data.phone,
      guardianIds: [guardianRef.id],
      activationStatus: 'invited',
      createdByUid: caller.uid,
      createdAt: now,
      updatedAt: now,
    });
    tx.set(linkRef, {
      id: linkRef.id,
      studentId: studentRef.id,
      studentUid: null,
      guardianId: guardianRef.id,
      guardianUid: null,
      guardianEmail: data.guardianEmail.toLowerCase(),
      relation: data.guardianRelation,
      isPrimary: true,
      verified: true,
      createdByUid: caller.uid,
      createdAt: now,
    });
    tx.set(inviteRef, {
      id: inviteRef.id,
      email: data.email.toLowerCase(),
      role: 'student',
      fullName: data.fullName,
      phone: data.phone,
      studentId: studentRef.id,
      guardianId: guardianRef.id,
      tokenHash,
      status: 'pending',
      issuedByUid: caller.uid,
      expiresAt,
      createdAt: now,
      updatedAt: now,
    });
  });

  return { ok: true, studentId: studentRef.id, guardianId: guardianRef.id, invitationId: inviteRef.id };
});

export const processGatePassDecision = onCall(async (request) => {
  const caller = await requireRole(request.auth?.uid, request.auth?.token, [
    'class_teacher',
    'hod',
    'guardian',
  ]);
  const schema = z.object({
    passId: z.string().min(1).max(128),
    decision: z.enum(['approved', 'rejected']),
    remarks: z.string().max(400).optional(),
    expectedVersion: z.number().int().min(1),
  });
  const input = schema.parse(request.data);
  if (input.decision === 'rejected' && (!input.remarks || input.remarks.trim().length < 3)) {
    throw new HttpsError('invalid-argument', 'Rejection reason is required.');
  }

  const passRef = db.collection('gatePassRequests').doc(input.passId);
  let qrPayload: string | null = null;
  let tokenId: string | null = null;
  let notifyStudentUid = '';
  let notifyTitle = '';
  let notifyBody = '';
  let eventType = '';

  await db.runTransaction(async (tx) => {
    const passSnap = await tx.get(passRef);
    if (!passSnap.exists) {
      throw new HttpsError('not-found', 'Gate pass request not found.');
    }
    const pass = passSnap.data()!;
    if (pass.version !== input.expectedVersion) {
      throw new HttpsError(
        'aborted',
        'Concurrent modification detected. Refresh and retry.'
      );
    }

    const now = FieldValue.serverTimestamp();
    const approvalRef = db.collection('gatePassApprovals').doc();
    notifyStudentUid = pass.studentUid;

    if (caller.role === 'class_teacher') {
      if (pass.status !== 'pending_teacher') {
        throw new HttpsError('failed-precondition', 'Pass is not awaiting Class Teacher.');
      }
      if (input.decision === 'rejected') {
        tx.update(passRef, {
          status: 'rejected',
          currentStage: 'closed',
          assignedTeacherUid: caller.uid,
          rejectedByRole: 'class_teacher',
          rejectionReason: input.remarks || 'Rejected by Class Teacher',
          version: pass.version + 1,
          lastActionByUid: caller.uid,
          updatedAt: now,
        });
        eventType = 'teacher_rejected';
        notifyTitle = 'Gate Pass Rejected by Class Teacher';
        notifyBody = input.remarks || 'Your request was rejected.';
      } else {
        tx.update(passRef, {
          status: 'pending_hod',
          currentStage: 'hod',
          assignedTeacherUid: caller.uid,
          version: pass.version + 1,
          lastActionByUid: caller.uid,
          updatedAt: now,
        });
        eventType = 'teacher_approved';
        notifyTitle = 'Class Teacher Approved';
        notifyBody = 'Your pass moved to HOD review.';
      }
    } else if (caller.role === 'hod') {
      if (pass.status !== 'pending_hod') {
        throw new HttpsError('failed-precondition', 'Pass is not awaiting HOD.');
      }
      if (input.decision === 'rejected') {
        tx.update(passRef, {
          status: 'rejected',
          currentStage: 'closed',
          hodUid: caller.uid,
          rejectedByRole: 'hod',
          rejectionReason: input.remarks || 'Rejected by HOD',
          version: pass.version + 1,
          lastActionByUid: caller.uid,
          updatedAt: now,
        });
        eventType = 'hod_rejected';
        notifyTitle = 'Gate Pass Rejected by HOD';
        notifyBody = input.remarks || 'Your request was rejected by HOD.';
      } else {
        tx.update(passRef, {
          status: 'pending_guardian',
          currentStage: 'guardian',
          hodUid: caller.uid,
          version: pass.version + 1,
          lastActionByUid: caller.uid,
          updatedAt: now,
        });
        eventType = 'hod_approved';
        notifyTitle = 'HOD Approved';
        notifyBody = 'Awaiting Parent/Guardian confirmation.';
      }
    } else if (caller.role === 'guardian') {
      if (pass.status !== 'pending_guardian') {
        throw new HttpsError('failed-precondition', 'Pass is not awaiting Guardian.');
      }
      if (pass.guardianUid && pass.guardianUid !== caller.uid && pass.guardianEmail !== caller.email) {
        throw new HttpsError('permission-denied', 'Not the linked guardian for this student.');
      }
      if (input.decision === 'rejected') {
        tx.update(passRef, {
          status: 'rejected',
          currentStage: 'closed',
          guardianUid: caller.uid,
          rejectedByRole: 'guardian',
          rejectionReason: input.remarks || 'Rejected by Parent/Guardian',
          version: pass.version + 1,
          lastActionByUid: caller.uid,
          updatedAt: now,
        });
        eventType = 'guardian_rejected';
        notifyTitle = 'Gate Pass Declined by Parent/Guardian';
        notifyBody = input.remarks || 'Guardian declined the exit request.';
      } else {
        const secret = getQrSigningSecret();
        const rawToken = crypto.randomBytes(32).toString('hex');
        const tokenHash = hashToken(rawToken, secret);
        const tokenRef = db.collection('gatePassTokens').doc();
        tokenId = tokenRef.id;
        qrPayload = `CG1.${tokenId}.${rawToken}`;

        const settingsSnap = await tx.get(db.collection('systemSettings').doc('default'));
        const expiryMinutes = settingsSnap.exists
          ? Number(settingsSnap.data()?.qrExpiryMinutes || 180)
          : 180;

        tx.set(tokenRef, {
          id: tokenRef.id,
          passId: pass.id,
          studentId: pass.studentId,
          studentUid: pass.studentUid,
          tokenHash,
          status: 'active',
          exitUsed: false,
          returnUsed: false,
          expiresAt: Timestamp.fromMillis(Date.now() + expiryMinutes * 60 * 1000),
          createdAt: now,
          updatedAt: now,
        });
        tx.update(passRef, {
          status: 'approved_qr_ready',
          currentStage: 'qr_active',
          guardianUid: caller.uid,
          qrTokenId: tokenRef.id,
          version: pass.version + 1,
          lastActionByUid: caller.uid,
          updatedAt: now,
        });
        eventType = 'qr_generated';
        notifyTitle = 'QR Gate Pass Ready';
        notifyBody = 'All approvals complete. Your secure QR pass is ready.';
      }
    }

    tx.set(approvalRef, {
      id: approvalRef.id,
      passId: pass.id,
      studentUid: pass.studentUid,
      stage: caller.role,
      decision: input.decision,
      actorUid: caller.uid,
      actorName: caller.fullName,
      actorRole: caller.role,
      remarks: input.remarks || null,
      expectedVersion: input.expectedVersion,
      decidedAt: now,
    });
  });

  if (notifyStudentUid && eventType) {
    await dispatchNotification({
      recipientUid: notifyStudentUid,
      recipientRole: 'student',
      passId: input.passId,
      eventType,
      title: notifyTitle,
      body: notifyBody,
    });
  }

  return { ok: true, tokenId, qrPayload };
});

export const verifyAndRecordGateScan = onCall(async (request) => {
  const caller = await requireRole(request.auth?.uid, request.auth?.token, ['security_guard']);
  const schema = z.object({
    qrPayload: z.string().min(10).max(300),
    action: z.enum(['exit', 'return']),
  });
  const input = schema.parse(request.data);
  const parts = input.qrPayload.trim().split('.');
  if (parts.length !== 3 || parts[0] !== 'CG1') {
    throw new HttpsError('invalid-argument', 'Invalid QR token format.');
  }
  const [, tokenId, rawToken] = parts;
  const secret = getQrSigningSecret();
  const computedHash = hashToken(rawToken, secret);

  const tokenRef = db.collection('gatePassTokens').doc(tokenId);
  const now = FieldValue.serverTimestamp();
  let guardianUid: string | null = null;
  let guardianEmail = '';
  let studentName = '';
  let passId = '';
  let isLateReturn = false;

  await db.runTransaction(async (tx) => {
    const tokenSnap = await tx.get(tokenRef);
    if (!tokenSnap.exists) {
      throw new HttpsError('not-found', 'Unknown gate pass token.');
    }
    const token = tokenSnap.data()!;
    passId = token.passId;
    const passRef = db.collection('gatePassRequests').doc(passId);
    const passSnap = await tx.get(passRef);
    if (!passSnap.exists) {
      throw new HttpsError('not-found', 'Linked gate pass request missing.');
    }
    const pass = passSnap.data()!;
    guardianUid = pass.guardianUid || null;
    guardianEmail = pass.guardianEmail || '';
    studentName = pass.studentName || '';

    const movementRef = db.collection('gateMovements').doc();

    if (token.tokenHash !== computedHash) {
      tx.set(movementRef, {
        id: movementRef.id,
        passId,
        tokenId,
        studentId: pass.studentId,
        studentUid: pass.studentUid,
        studentName,
        rollNumber: pass.rollNumber,
        semesterNumber: pass.semesterNumber,
        divisionName: pass.divisionName,
        movementType: 'invalid_attempt',
        guardUid: caller.uid,
        guardName: caller.fullName,
        scanResult: 'rejected_invalid',
        remarks: 'Token signature mismatch',
        isLateReturn: false,
        createdAt: now,
      });
      throw new HttpsError('permission-denied', 'QR signature verification failed.');
    }

    if (token.status === 'revoked') {
      throw new HttpsError('failed-precondition', 'Pass has been revoked.');
    }
    if (token.expiresAt && token.expiresAt.toMillis() < Date.now() && !token.exitUsed) {
      throw new HttpsError('deadline-exceeded', 'QR pass has expired.');
    }

    if (input.action === 'exit') {
      if (token.exitUsed || token.status !== 'active') {
        throw new HttpsError('already-exists', 'Duplicate exit scan rejected.');
      }
      tx.update(tokenRef, {
        status: 'exited',
        exitUsed: true,
        exitedAt: now,
        updatedAt: now,
      });
      tx.update(passRef, {
        status: 'exited',
        currentStage: 'exited',
        version: pass.version + 1,
        lastActionByUid: caller.uid,
        updatedAt: now,
      });
      tx.set(movementRef, {
        id: movementRef.id,
        passId,
        tokenId,
        studentId: pass.studentId,
        studentUid: pass.studentUid,
        studentName,
        rollNumber: pass.rollNumber,
        semesterNumber: pass.semesterNumber,
        divisionName: pass.divisionName,
        movementType: 'exit',
        guardUid: caller.uid,
        guardName: caller.fullName,
        scanResult: 'valid_exit',
        expectedReturnAt: pass.expectedReturnAt,
        actualTime: now,
        isLateReturn: false,
        createdAt: now,
      });
    } else {
      if (!token.exitUsed) {
        throw new HttpsError('failed-precondition', 'Cannot record return before exit.');
      }
      if (token.returnUsed || token.status === 'used') {
        throw new HttpsError('already-exists', 'Duplicate return scan rejected.');
      }
      const expectedMs = pass.expectedReturnAt?.toMillis ? pass.expectedReturnAt.toMillis() : Date.now();
      isLateReturn = Date.now() > expectedMs + 15 * 60 * 1000;
      tx.update(tokenRef, {
        status: 'used',
        returnUsed: true,
        returnedAt: now,
        updatedAt: now,
      });
      tx.update(passRef, {
        status: 'completed',
        currentStage: 'closed',
        version: pass.version + 1,
        lastActionByUid: caller.uid,
        updatedAt: now,
      });
      tx.set(movementRef, {
        id: movementRef.id,
        passId,
        tokenId,
        studentId: pass.studentId,
        studentUid: pass.studentUid,
        studentName,
        rollNumber: pass.rollNumber,
        semesterNumber: pass.semesterNumber,
        divisionName: pass.divisionName,
        movementType: 'return',
        guardUid: caller.uid,
        guardName: caller.fullName,
        scanResult: 'valid_return',
        expectedReturnAt: pass.expectedReturnAt,
        actualTime: now,
        isLateReturn,
        createdAt: now,
      });
    }
  });

  await dispatchNotification({
    recipientUid: guardianUid,
    recipientEmail: guardianEmail,
    recipientRole: 'guardian',
    passId,
    eventType: input.action === 'exit' ? 'exit_confirmed' : 'return_confirmed',
    title: input.action === 'exit' ? `Campus Exit: ${studentName}` : `Campus Return: ${studentName}`,
    body:
      input.action === 'exit'
        ? `${studentName} exited SES Polytechnic Solapur campus gate.`
        : `${studentName} safely returned to campus${isLateReturn ? ' (marked late return)' : ''}.`,
  });

  return { ok: true, action: input.action, studentName, isLateReturn };
});
