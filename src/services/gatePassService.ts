import {
  collection,
  doc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  formatQrPayload,
  generateOpaqueTokenHex,
  parseQrPayload,
  saveEphemeralQrSecret,
  sha256Hex,
} from '../lib/crypto';
import {
  BRANCH_CODE,
  BRANCH_ID,
  INSTITUTION_ID,
  type CreateGatePassInput,
} from '../lib/validation';
import type {
  GatePassRequest,
  GuardianRecord,
  StudentRecord,
  SystemSettings,
  UserRole,
} from '../types/campusgate';
import { recordAuditLog } from './auditService';
import { dispatchAppNotification } from './notificationService';

export async function submitGatePassRequest(params: {
  student: StudentRecord;
  guardian: GuardianRecord;
  studentUid: string;
  input: CreateGatePassInput;
  assignedTeacherUid?: string | null;
  settings?: SystemSettings | null;
}): Promise<string> {
  const { student, guardian, studentUid, input, assignedTeacherUid, settings } = params;

  // Duplicate active pass & daily limit validation
  const activeSnap = await getDocs(
    query(collection(db, 'gatePassRequests'), where('studentUid', '==', studentUid))
  );
  const existingPasses = activeSnap.docs.map((d) => d.data() as GatePassRequest);
  const hasOpenPass = existingPasses.some((p) =>
    ['pending_teacher', 'pending_hod', 'pending_guardian', 'approved_qr_ready', 'exited'].includes(
      p.status
    )
  );
  if (hasOpenPass) {
    throw new Error(
      'You already have an active or pending gate pass request. Complete or cancel it before submitting another.'
    );
  }

  const todayPrefix = new Date().toISOString().slice(0, 10);
  const todayCount = existingPasses.filter((p) => {
    const ms = p.createdAt?.toMillis ? p.createdAt.toMillis() : 0;
    return ms > 0 && new Date(ms).toISOString().slice(0, 10) === todayPrefix;
  }).length;
  const maxDaily = settings?.maxDailyPassesPerStudent ?? 2;
  if (todayCount >= maxDaily) {
    throw new Error(`Daily gate pass limit (${maxDaily}) reached.`);
  }

  const passRef = doc(collection(db, 'gatePassRequests'));
  const passNumber = `CG-CO-${new Date().getFullYear()}-${String(
    Math.floor(1000 + Math.random() * 9000)
  )}`;
  const now = serverTimestamp();

  const batch = writeBatch(db);
  batch.set(passRef, {
    id: passRef.id,
    passNumber,
    institutionId: INSTITUTION_ID,
    branchId: BRANCH_ID,
    branchCode: BRANCH_CODE,
    academicYearId: student.academicYearId,
    semesterNumber: student.semesterNumber,
    divisionName: student.divisionName,
    studentId: student.id,
    studentUid,
    studentName: student.fullName,
    rollNumber: student.rollNumber,
    assignedTeacherUid: assignedTeacherUid || null,
    hodUid: null,
    guardianId: guardian.id,
    guardianUid: guardian.uid || null,
    guardianEmail: guardian.email.toLowerCase(),
    reasonCategory: input.reasonCategory,
    reasonDetails: input.reasonDetails.trim(),
    requestedExitAt: Timestamp.fromDate(new Date(input.requestedExitAt)),
    expectedReturnAt: Timestamp.fromDate(new Date(input.expectedReturnAt)),
    status: 'pending_teacher',
    currentStage: 'class_teacher',
    rejectedByRole: null,
    rejectionReason: null,
    qrTokenId: null,
    version: 1,
    lastActionByUid: studentUid,
    createdAt: now,
    updatedAt: now,
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `gatePassRequests/${passRef.id}`);
  }

  await dispatchAppNotification({
    recipientUid: assignedTeacherUid || null,
    recipientRole: 'class_teacher',
    passId: passRef.id,
    eventType: 'request_submitted',
    title: `New Gate Pass: ${student.fullName} (${student.rollNumber})`,
    body: `Sem ${student.semesterNumber} Div ${student.divisionName} · ${input.reasonCategory}`,
  });

  await recordAuditLog({
    actorUid: studentUid,
    actorRole: 'student',
    actorEmail: student.email,
    action: 'SUBMIT_GATE_PASS',
    targetCollection: 'gatePassRequests',
    targetId: passRef.id,
    details: `${passNumber} submitted for ${input.reasonCategory}`,
    severity: 'info',
  });

  return passRef.id;
}

export async function processSequentialDecision(params: {
  passId: string;
  expectedVersion: number;
  decision: 'approved' | 'rejected';
  remarks?: string;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  actorRole: 'class_teacher' | 'hod' | 'guardian';
  qrExpiryMinutes?: number;
}): Promise<{ qrPayload?: string; tokenId?: string }> {
  const {
    passId,
    expectedVersion,
    decision,
    remarks,
    actorUid,
    actorName,
    actorEmail,
    actorRole,
    qrExpiryMinutes = 180,
  } = params;

  if (decision === 'rejected' && (!remarks || remarks.trim().length < 3)) {
    throw new Error('Rejection reason (minimum 3 characters) is required.');
  }

  const passRef = doc(db, 'gatePassRequests', passId);
  const approvalRef = doc(collection(db, 'gatePassApprovals'));

  // Pre-generate opaque QR token & hash if Guardian approves
  let generatedRawToken = '';
  let generatedHash = '';
  let generatedTokenId = '';
  if (actorRole === 'guardian' && decision === 'approved') {
    generatedRawToken = generateOpaqueTokenHex(32);
    generatedHash = await sha256Hex(generatedRawToken);
    generatedTokenId = doc(collection(db, 'gatePassTokens')).id;
  }

  const safeExpiryMinutes = Number.isFinite(qrExpiryMinutes)
    ? Math.min(720, Math.max(15, Math.round(qrExpiryMinutes)))
    : 180;

  let studentUid = '';
  let studentName = '';
  let guardianEmail = '';
  let guardianUid: string | null = null;
  let debugPassStatus = 'unknown';
  let debugPassStage = 'unknown';
  let debugUserRole = 'unknown';
  let debugUserStatus = 'unknown';

  try {
    await runTransaction(db, async (tx) => {
      const actorRef = doc(db, 'users', actorUid);
      const actorSnap = await tx.get(actorRef);
      if (!actorSnap.exists()) {
        throw new Error('Your user profile record was not found. Please sign out and sign in again.');
      }
      const actorData = actorSnap.data() as {
        role?: string;
        status?: string;
        fullName?: string;
      };
      debugUserRole = String(actorData.role || 'unknown');
      debugUserStatus = String(actorData.status || 'unknown');

      if (actorData.status !== 'active') {
        throw new Error(
          `Your account status is "${debugUserStatus}". Contact Super Admin to activate your account.`
        );
      }
      if (actorData.role !== actorRole) {
        throw new Error(
          `Role mismatch: your account is registered as "${debugUserRole}", not "${actorRole}". Please refresh the page.`
        );
      }

      const rawActorName = (actorName || actorData.fullName || actorEmail || 'CampusGate User').trim();
      const resolvedActorName = (rawActorName.length >= 2 ? rawActorName : 'CampusGate User').slice(
        0,
        120
      );

      const snap = await tx.get(passRef);
      if (!snap.exists()) {
        throw new Error('Gate pass request not found.');
      }
      const pass = snap.data() as GatePassRequest;
      studentUid = pass.studentUid;
      studentName = pass.studentName;
      guardianEmail = pass.guardianEmail;
      guardianUid = pass.guardianUid || null;
      debugPassStatus = pass.status;
      debugPassStage = pass.currentStage;

      if (pass.version !== expectedVersion) {
        throw new Error(
          'This gate pass was already updated by another operation. Please refresh to view the latest state.'
        );
      }

      const now = serverTimestamp();

      if (actorRole === 'class_teacher') {
        if (pass.status !== 'pending_teacher' || pass.currentStage !== 'class_teacher') {
          throw new Error('Pass is no longer awaiting Class Teacher decision.');
        }
        if (pass.assignedTeacherUid && pass.assignedTeacherUid !== actorUid) {
          const taRef = doc(
            db,
            'teacherAssignments',
            `ta_sem${pass.semesterNumber}_${pass.divisionName}_${pass.academicYearId}`
          );
          const taSnap = await tx.get(taRef);
          const taData = taSnap.exists() ? taSnap.data() : null;
          if (!taData || !taData.active || taData.teacherUid !== actorUid) {
            throw new Error(
              `This gate pass is assigned to another Class Teacher for Sem ${pass.semesterNumber} Div ${pass.divisionName}.`
            );
          }
        }
        if (decision === 'approved') {
          tx.update(passRef, {
            status: 'pending_hod',
            currentStage: 'hod',
            assignedTeacherUid: actorUid,
            version: pass.version + 1,
            lastActionByUid: actorUid,
            updatedAt: now,
          });
        } else {
          tx.update(passRef, {
            status: 'rejected',
            currentStage: 'closed',
            assignedTeacherUid: actorUid,
            rejectedByRole: 'class_teacher',
            rejectionReason: remarks!.trim(),
            version: pass.version + 1,
            lastActionByUid: actorUid,
            updatedAt: now,
          });
        }
      } else if (actorRole === 'hod') {
        if (pass.status !== 'pending_hod' || pass.currentStage !== 'hod') {
          throw new Error('Pass is no longer awaiting HOD decision.');
        }
        if (decision === 'approved') {
          tx.update(passRef, {
            status: 'pending_guardian',
            currentStage: 'guardian',
            hodUid: actorUid,
            version: pass.version + 1,
            lastActionByUid: actorUid,
            updatedAt: now,
          });
        } else {
          tx.update(passRef, {
            status: 'rejected',
            currentStage: 'closed',
            hodUid: actorUid,
            rejectedByRole: 'hod',
            rejectionReason: remarks!.trim(),
            version: pass.version + 1,
            lastActionByUid: actorUid,
            updatedAt: now,
          });
        }
      } else if (actorRole === 'guardian') {
        if (pass.status !== 'pending_guardian' || pass.currentStage !== 'guardian') {
          throw new Error('Pass is no longer awaiting Parent/Guardian confirmation.');
        }
        if (
          pass.guardianUid !== actorUid &&
          pass.guardianEmail.trim().toLowerCase() !== actorEmail.trim().toLowerCase()
        ) {
          throw new Error('Only the linked Parent/Guardian can confirm this request.');
        }

        if (decision === 'approved') {
          const tokenRef = doc(db, 'gatePassTokens', generatedTokenId);
          tx.update(passRef, {
            status: 'approved_qr_ready',
            currentStage: 'qr_active',
            guardianUid: actorUid,
            qrTokenId: generatedTokenId,
            version: pass.version + 1,
            lastActionByUid: actorUid,
            updatedAt: now,
          });
          tx.set(tokenRef, {
            id: generatedTokenId,
            passId,
            studentId: pass.studentId,
            studentUid: pass.studentUid,
            tokenHash: generatedHash,
            status: 'active',
            exitUsed: false,
            returnUsed: false,
            expiresAt: Timestamp.fromMillis(Date.now() + safeExpiryMinutes * 60 * 1000),
            exitedAt: null,
            returnedAt: null,
            revokedAt: null,
            revokedByUid: null,
            revocationReason: null,
            createdAt: now,
            updatedAt: now,
          });
        } else {
          tx.update(passRef, {
            status: 'rejected',
            currentStage: 'closed',
            guardianUid: actorUid,
            rejectedByRole: 'guardian',
            rejectionReason: remarks!.trim(),
            version: pass.version + 1,
            lastActionByUid: actorUid,
            updatedAt: now,
          });
        }
      }

      tx.set(approvalRef, {
        id: approvalRef.id,
        passId,
        studentUid: pass.studentUid,
        stage: actorRole,
        decision,
        actorUid,
        actorName: resolvedActorName,
        actorRole,
        remarks: remarks?.trim() || null,
        expectedVersion,
        decidedAt: now,
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
      const diagError = new Error(
        `${error.message} [actorRole=${actorRole}, userRole=${debugUserRole}, userStatus=${debugUserStatus}, passStatus=${debugPassStatus}, passStage=${debugPassStage}]`
      );
      handleFirestoreError(diagError, OperationType.UPDATE, `gatePassRequests/${passId}`);
    }
    throw error;
  }

  let qrPayload: string | undefined;
  if (actorRole === 'guardian' && decision === 'approved' && generatedTokenId) {
    qrPayload = formatQrPayload(generatedTokenId, generatedRawToken);
    saveEphemeralQrSecret(passId, qrPayload);
  }

  // Notify next stage / student
  if (actorRole === 'class_teacher') {
    await dispatchAppNotification({
      recipientUid: studentUid,
      recipientRole: 'student',
      passId,
      eventType: decision === 'approved' ? 'teacher_approved' : 'teacher_rejected',
      title: decision === 'approved' ? 'Class Teacher Approved' : 'Rejected by Class Teacher',
      body:
        decision === 'approved'
          ? 'Your gate pass moved to HOD approval.'
          : remarks || 'Rejected by Class Teacher.',
    });
    if (decision === 'approved') {
      await dispatchAppNotification({
        recipientRole: 'hod',
        passId,
        eventType: 'teacher_approved',
        title: `HOD Review Needed: ${studentName}`,
        body: 'Class Teacher approved gate pass awaiting HOD decision.',
      });
    }
  } else if (actorRole === 'hod') {
    await dispatchAppNotification({
      recipientUid: studentUid,
      recipientRole: 'student',
      passId,
      eventType: decision === 'approved' ? 'hod_approved' : 'hod_rejected',
      title: decision === 'approved' ? 'HOD Approved' : 'Rejected by HOD',
      body:
        decision === 'approved'
          ? 'Awaiting Parent/Guardian confirmation.'
          : remarks || 'Rejected by HOD.',
    });
    if (decision === 'approved') {
      await dispatchAppNotification({
        recipientUid: guardianUid,
        recipientEmail: guardianEmail,
        recipientRole: 'guardian',
        passId,
        eventType: 'hod_approved',
        title: `Parent Confirmation Required: ${studentName}`,
        body: 'Class Teacher & HOD approved. Confirm to issue QR Gate Pass.',
      });
    }
  } else if (actorRole === 'guardian') {
    await dispatchAppNotification({
      recipientUid: studentUid,
      recipientRole: 'student',
      passId,
      eventType: decision === 'approved' ? 'qr_generated' : 'guardian_rejected',
      title: decision === 'approved' ? 'QR Gate Pass Activated' : 'Declined by Parent/Guardian',
      body:
        decision === 'approved'
          ? 'All approvals complete. Open your Student Dashboard to activate/present your QR pass.'
          : remarks || 'Parent/Guardian declined the request.',
    });
  }

  await recordAuditLog({
    actorUid,
    actorRole,
    actorEmail,
    action: `STAGE_${actorRole.toUpperCase()}_${decision.toUpperCase()}`,
    targetCollection: 'gatePassRequests',
    targetId: passId,
    details: `Version ${expectedVersion} -> ${expectedVersion + 1}${remarks ? ` (${remarks})` : ''}`,
    severity: decision === 'rejected' ? 'warning' : 'info',
  });

  return { qrPayload, tokenId: generatedTokenId || undefined };
}

export async function rotateStudentQrToken(params: {
  passId: string;
  tokenId: string;
  studentUid: string;
  studentEmail: string;
}): Promise<string> {
  const rawToken = generateOpaqueTokenHex(32);
  const newHash = await sha256Hex(rawToken);
  const tokenRef = doc(db, 'gatePassTokens', params.tokenId);

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(tokenRef);
      if (!snap.exists()) {
        throw new Error('QR token record not found.');
      }
      const data = snap.data();
      if (data.status !== 'active' || data.exitUsed) {
        throw new Error('Cannot rotate QR token after exit or revocation.');
      }
      tx.update(tokenRef, {
        tokenHash: newHash,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
      handleFirestoreError(error, OperationType.UPDATE, `gatePassTokens/${params.tokenId}`);
    }
    throw error;
  }

  const qrPayload = formatQrPayload(params.tokenId, rawToken);
  saveEphemeralQrSecret(params.passId, qrPayload);

  await recordAuditLog({
    actorUid: params.studentUid,
    actorRole: 'student',
    actorEmail: params.studentEmail,
    action: 'ROTATE_QR_TOKEN',
    targetCollection: 'gatePassTokens',
    targetId: params.tokenId,
    details: 'Student minted a fresh opaque QR token hash on active device.',
    severity: 'info',
  });

  return qrPayload;
}

export async function revokeActiveGatePass(params: {
  passId: string;
  expectedVersion: number;
  tokenId?: string | null;
  actorUid: string;
  actorRole: UserRole;
  actorEmail: string;
  reason: string;
}): Promise<void> {
  const passRef = doc(db, 'gatePassRequests', params.passId);
  let studentUid = '';
  let guardianEmail = '';
  let guardianUid: string | null = null;
  let debugPassStatus = 'unknown';
  let debugUserRole = 'unknown';
  let debugUserStatus = 'unknown';

  try {
    await runTransaction(db, async (tx) => {
      const actorSnap = await tx.get(doc(db, 'users', params.actorUid));
      if (!actorSnap.exists()) {
        throw new Error('Your user profile record was not found.');
      }
      const actorData = actorSnap.data() as { role?: string; status?: string };
      debugUserRole = String(actorData.role || 'unknown');
      debugUserStatus = String(actorData.status || 'unknown');

      if (actorData.status !== 'active') {
        throw new Error(
          `Your account status is "${debugUserStatus}". Contact Super Admin to activate your account.`
        );
      }
      if (!['super_admin', 'hod', 'class_teacher'].includes(debugUserRole)) {
        throw new Error('Only Super Admin, HOD, or Class Teacher can revoke an active QR pass.');
      }

      const passSnap = await tx.get(passRef);
      if (!passSnap.exists()) throw new Error('Gate pass not found.');
      const pass = passSnap.data() as GatePassRequest;
      studentUid = pass.studentUid;
      guardianEmail = pass.guardianEmail;
      guardianUid = pass.guardianUid || null;
      debugPassStatus = pass.status;

      if (pass.version !== params.expectedVersion) {
        throw new Error('Pass state changed concurrently. Refresh and try again.');
      }
      if (pass.status !== 'approved_qr_ready') {
        throw new Error('Only active un-exited QR passes can be revoked.');
      }

      const tokenRef = params.tokenId ? doc(db, 'gatePassTokens', params.tokenId) : null;
      let canUpdateToken = false;
      if (tokenRef) {
        const tokenSnap = await tx.get(tokenRef);
        if (tokenSnap.exists()) {
          const tokenStatus = tokenSnap.data().status as string;
          if (['used', 'revoked', 'expired'].includes(tokenStatus)) {
            throw new Error(`Cannot revoke pass because QR token is already ${tokenStatus}.`);
          }
          canUpdateToken = true;
        }
      }

      const now = serverTimestamp();
      tx.update(passRef, {
        status: 'revoked',
        currentStage: 'closed',
        rejectionReason: params.reason.trim(),
        version: pass.version + 1,
        lastActionByUid: params.actorUid,
        updatedAt: now,
      });

      if (tokenRef && canUpdateToken) {
        tx.update(tokenRef, {
          status: 'revoked',
          revokedAt: now,
          revokedByUid: params.actorUid,
          revocationReason: params.reason.trim(),
          updatedAt: now,
        });
      }
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
      const diagError = new Error(
        `${error.message} [action=revoke, actorRole=${params.actorRole}, userRole=${debugUserRole}, userStatus=${debugUserStatus}, passStatus=${debugPassStatus}]`
      );
      handleFirestoreError(diagError, OperationType.UPDATE, `gatePassRequests/${params.passId}`);
    }
    throw error;
  }

  await dispatchAppNotification({
    recipientUid: studentUid,
    recipientRole: 'student',
    passId: params.passId,
    eventType: 'pass_revoked',
    title: 'Gate Pass Revoked',
    body: params.reason,
  });

  await dispatchAppNotification({
    recipientUid: guardianUid,
    recipientEmail: guardianEmail,
    recipientRole: 'guardian',
    passId: params.passId,
    eventType: 'pass_revoked',
    title: 'Student Gate Pass Revoked',
    body: params.reason,
  });

  await recordAuditLog({
    actorUid: params.actorUid,
    actorRole: params.actorRole,
    actorEmail: params.actorEmail,
    action: 'REVOKE_GATE_PASS',
    targetCollection: 'gatePassRequests',
    targetId: params.passId,
    details: params.reason,
    severity: 'security',
  });
}

export async function verifyAndRecordGateScan(params: {
  qrPayload: string;
  mode: 'auto' | 'exit' | 'return';
  guardUid: string;
  guardName: string;
  guardEmail: string;
  lateReturnGraceMinutes?: number;
}): Promise<{
  ok: boolean;
  scanResult: string;
  message: string;
  studentName?: string;
  rollNumber?: string;
  passNumber?: string;
  isLateReturn?: boolean;
}> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error(
      'Offline mode detected. Security Guard QR verification strictly requires live online validation.'
    );
  }

  const parsed = parseQrPayload(params.qrPayload);
  if (!parsed) {
    const failMovRef = doc(collection(db, 'gateMovements'));
    await writeBatch(db)
      .set(failMovRef, {
        id: failMovRef.id,
        passId: null,
        tokenId: null,
        studentId: null,
        studentUid: null,
        studentName: null,
        rollNumber: null,
        semesterNumber: null,
        divisionName: null,
        movementType: 'invalid_attempt',
        guardUid: params.guardUid,
        guardName: params.guardName,
        scanResult: 'rejected_invalid',
        remarks: 'Malformed QR payload scanned at gate',
        expectedReturnAt: null,
        actualTime: serverTimestamp(),
        isLateReturn: false,
        createdAt: serverTimestamp(),
      })
      .commit();

    return {
      ok: false,
      scanResult: 'rejected_invalid',
      message: 'Unrecognized QR pass format. Entry/Exit denied.',
    };
  }

  const computedHash = await sha256Hex(parsed.rawToken);
  const tokenRef = doc(db, 'gatePassTokens', parsed.tokenId);
  const graceMs = (params.lateReturnGraceMinutes ?? 15) * 60 * 1000;

  let outcome: {
    ok: boolean;
    scanResult: string;
    message: string;
    studentName?: string;
    rollNumber?: string;
    passNumber?: string;
    isLateReturn?: boolean;
    guardianUid?: string | null;
    guardianEmail?: string;
    passId?: string;
    studentUid?: string;
    actionTaken?: 'exit' | 'return';
  } = {
    ok: false,
    scanResult: 'rejected_invalid',
    message: 'Verification failed.',
  };

  try {
    await runTransaction(db, async (tx) => {
      const tokenSnap = await tx.get(tokenRef);
      const movRef = doc(collection(db, 'gateMovements'));
      const now = serverTimestamp();

      if (!tokenSnap.exists()) {
        tx.set(movRef, {
          id: movRef.id,
          passId: null,
          tokenId: parsed.tokenId,
          studentId: null,
          studentUid: null,
          studentName: null,
          rollNumber: null,
          semesterNumber: null,
          divisionName: null,
          movementType: 'invalid_attempt',
          guardUid: params.guardUid,
          guardName: params.guardName,
          scanResult: 'rejected_invalid',
          remarks: 'Token ID not found in Firestore',
          expectedReturnAt: null,
          actualTime: now,
          isLateReturn: false,
          createdAt: now,
        });
        outcome = {
          ok: false,
          scanResult: 'rejected_invalid',
          message: 'Invalid QR token: Pass does not exist.',
        };
        return;
      }

      const token = tokenSnap.data();
      const passRef = doc(db, 'gatePassRequests', token.passId);
      const passSnap = await tx.get(passRef);
      if (!passSnap.exists()) {
        outcome = {
          ok: false,
          scanResult: 'rejected_invalid',
          message: 'Linked gate pass request missing.',
        };
        return;
      }
      const pass = passSnap.data() as GatePassRequest;

      const logRejected = (
        scanResult:
          | 'rejected_invalid'
          | 'rejected_expired'
          | 'rejected_revoked'
          | 'rejected_duplicate'
          | 'rejected_return_before_exit',
        remarks: string
      ) => {
        tx.set(movRef, {
          id: movRef.id,
          passId: pass.id,
          tokenId: parsed.tokenId,
          studentId: pass.studentId,
          studentUid: pass.studentUid,
          studentName: pass.studentName,
          rollNumber: pass.rollNumber,
          semesterNumber: pass.semesterNumber,
          divisionName: pass.divisionName,
          movementType: 'invalid_attempt',
          guardUid: params.guardUid,
          guardName: params.guardName,
          scanResult,
          remarks,
          expectedReturnAt: pass.expectedReturnAt,
          actualTime: now,
          isLateReturn: false,
          createdAt: now,
        });
      };

      if (token.tokenHash !== computedHash) {
        logRejected('rejected_invalid', 'Cryptographic hash mismatch');
        outcome = {
          ok: false,
          scanResult: 'rejected_invalid',
          message: 'Tampered or superseded QR token. Ask student to refresh their active QR pass.',
          studentName: pass.studentName,
          rollNumber: pass.rollNumber,
          passNumber: pass.passNumber,
        };
        return;
      }

      if (token.status === 'revoked' || pass.status === 'revoked') {
        logRejected('rejected_revoked', 'Pass was revoked by college authority');
        outcome = {
          ok: false,
          scanResult: 'rejected_revoked',
          message: 'Pass has been REVOKED. Do not allow movement.',
          studentName: pass.studentName,
          rollNumber: pass.rollNumber,
          passNumber: pass.passNumber,
        };
        return;
      }

      if (token.status === 'used' || (token.exitUsed && token.returnUsed)) {
        logRejected('rejected_duplicate', 'Pass already completed exit and return');
        outcome = {
          ok: false,
          scanResult: 'rejected_duplicate',
          message: 'Duplicate scan rejected: Pass already used for both exit and return.',
          studentName: pass.studentName,
          rollNumber: pass.rollNumber,
          passNumber: pass.passNumber,
        };
        return;
      }

      const targetAction: 'exit' | 'return' =
        params.mode === 'auto' ? (token.exitUsed ? 'return' : 'exit') : params.mode;

      if (targetAction === 'exit') {
        if (token.exitUsed || token.status !== 'active') {
          logRejected('rejected_duplicate', 'Duplicate exit scan attempted');
          outcome = {
            ok: false,
            scanResult: 'rejected_duplicate',
            message: 'Duplicate EXIT rejected: Student already exited on this pass.',
            studentName: pass.studentName,
            rollNumber: pass.rollNumber,
            passNumber: pass.passNumber,
          };
          return;
        }
        const expMs = token.expiresAt?.toMillis ? token.expiresAt.toMillis() : 0;
        if (expMs > 0 && expMs < Date.now()) {
          logRejected('rejected_expired', 'QR token expired before exit');
          outcome = {
            ok: false,
            scanResult: 'rejected_expired',
            message: 'QR pass EXPIRED. Student must apply for a new pass.',
            studentName: pass.studentName,
            rollNumber: pass.rollNumber,
            passNumber: pass.passNumber,
          };
          return;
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
          lastActionByUid: params.guardUid,
          updatedAt: now,
        });
        tx.set(movRef, {
          id: movRef.id,
          passId: pass.id,
          tokenId: parsed.tokenId,
          studentId: pass.studentId,
          studentUid: pass.studentUid,
          studentName: pass.studentName,
          rollNumber: pass.rollNumber,
          semesterNumber: pass.semesterNumber,
          divisionName: pass.divisionName,
          movementType: 'exit',
          guardUid: params.guardUid,
          guardName: params.guardName,
          scanResult: 'valid_exit',
          remarks: 'Verified exit at main gate',
          expectedReturnAt: pass.expectedReturnAt,
          actualTime: now,
          isLateReturn: false,
          createdAt: now,
        });

        outcome = {
          ok: true,
          scanResult: 'valid_exit',
          message: `EXIT CONFIRMED for ${pass.studentName} (${pass.rollNumber}).`,
          studentName: pass.studentName,
          rollNumber: pass.rollNumber,
          passNumber: pass.passNumber,
          guardianUid: pass.guardianUid || null,
          guardianEmail: pass.guardianEmail,
          passId: pass.id,
          studentUid: pass.studentUid,
          actionTaken: 'exit',
        };
      } else {
        // Return mode
        if (!token.exitUsed) {
          logRejected('rejected_return_before_exit', 'Return scanned prior to campus exit');
          outcome = {
            ok: false,
            scanResult: 'rejected_return_before_exit',
            message: 'Return-before-exit blocked: Student has not exited campus yet.',
            studentName: pass.studentName,
            rollNumber: pass.rollNumber,
            passNumber: pass.passNumber,
          };
          return;
        }
        if (token.returnUsed) {
          logRejected('rejected_duplicate', 'Duplicate return scan attempted');
          outcome = {
            ok: false,
            scanResult: 'rejected_duplicate',
            message: 'Duplicate RETURN rejected: Student already marked returned.',
            studentName: pass.studentName,
            rollNumber: pass.rollNumber,
            passNumber: pass.passNumber,
          };
          return;
        }

        const expectedMs = pass.expectedReturnAt?.toMillis
          ? pass.expectedReturnAt.toMillis()
          : Date.now();
        const isLateReturn = Date.now() > expectedMs + graceMs;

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
          lastActionByUid: params.guardUid,
          updatedAt: now,
        });
        tx.set(movRef, {
          id: movRef.id,
          passId: pass.id,
          tokenId: parsed.tokenId,
          studentId: pass.studentId,
          studentUid: pass.studentUid,
          studentName: pass.studentName,
          rollNumber: pass.rollNumber,
          semesterNumber: pass.semesterNumber,
          divisionName: pass.divisionName,
          movementType: 'return',
          guardUid: params.guardUid,
          guardName: params.guardName,
          scanResult: 'valid_return',
          remarks: isLateReturn ? 'Returned late past grace period' : 'Returned on time',
          expectedReturnAt: pass.expectedReturnAt,
          actualTime: now,
          isLateReturn,
          createdAt: now,
        });

        outcome = {
          ok: true,
          scanResult: 'valid_return',
          message: `RETURN CONFIRMED for ${pass.studentName} (${pass.rollNumber})${
            isLateReturn ? ' — Marked Late Return' : ''
          }.`,
          studentName: pass.studentName,
          rollNumber: pass.rollNumber,
          passNumber: pass.passNumber,
          isLateReturn,
          guardianUid: pass.guardianUid || null,
          guardianEmail: pass.guardianEmail,
          passId: pass.id,
          studentUid: pass.studentUid,
          actionTaken: 'return',
        };
      }
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
      handleFirestoreError(error, OperationType.WRITE, `gatePassTokens/${parsed.tokenId}`);
    }
    throw error;
  }

  if (outcome.ok && outcome.passId && outcome.actionTaken) {
    const isExit = outcome.actionTaken === 'exit';
    await dispatchAppNotification({
      recipientUid: outcome.guardianUid,
      recipientEmail: outcome.guardianEmail,
      recipientRole: 'guardian',
      passId: outcome.passId,
      eventType: isExit ? 'exit_confirmed' : 'return_confirmed',
      title: isExit
        ? `Campus Exit Alert: ${outcome.studentName}`
        : `Campus Return Alert: ${outcome.studentName}`,
      body: isExit
        ? `${outcome.studentName} (${outcome.rollNumber}) exited SES Polytechnic College gate.`
        : `${outcome.studentName} (${outcome.rollNumber}) returned to campus${
            outcome.isLateReturn ? ' (late return recorded)' : ''
          }.`,
    });

    await dispatchAppNotification({
      recipientUid: outcome.studentUid,
      recipientRole: 'student',
      passId: outcome.passId,
      eventType: isExit ? 'exit_confirmed' : 'return_confirmed',
      title: isExit ? 'Exit Recorded' : 'Return Recorded',
      body: outcome.message,
    });

    await recordAuditLog({
      actorUid: params.guardUid,
      actorRole: 'security_guard',
      actorEmail: params.guardEmail,
      action: isExit ? 'GATE_EXIT_VERIFIED' : 'GATE_RETURN_VERIFIED',
      targetCollection: 'gatePassRequests',
      targetId: outcome.passId,
      details: outcome.message,
      severity: outcome.isLateReturn ? 'warning' : 'info',
    });
  } else {
    await recordAuditLog({
      actorUid: params.guardUid,
      actorRole: 'security_guard',
      actorEmail: params.guardEmail,
      action: 'GATE_SCAN_REJECTED',
      targetCollection: 'gatePassTokens',
      targetId: parsed.tokenId,
      details: `${outcome.scanResult}: ${outcome.message}`,
      severity: 'security',
    });
  }

  return outcome;
}
