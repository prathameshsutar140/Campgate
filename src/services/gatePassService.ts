import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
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

const PASS_REQUIRED_KEYS = [
  'id',
  'passNumber',
  'institutionId',
  'branchId',
  'branchCode',
  'academicYearId',
  'semesterNumber',
  'divisionName',
  'studentId',
  'studentUid',
  'studentName',
  'rollNumber',
  'guardianId',
  'guardianEmail',
  'reasonCategory',
  'reasonDetails',
  'requestedExitAt',
  'expectedReturnAt',
  'status',
  'currentStage',
  'version',
  'lastActionByUid',
  'createdAt',
  'updatedAt',
] as const;

const PASS_ALLOWED_KEYS = new Set<string>([
  ...PASS_REQUIRED_KEYS,
  'assignedTeacherUid',
  'hodUid',
  'guardianUid',
  'rejectedByRole',
  'rejectionReason',
  'qrTokenId',
]);

const ID_RE = /^[a-zA-Z0-9_\-]+$/;

function isTimestampLike(val: unknown): boolean {
  return (
    val instanceof Timestamp ||
    (typeof val === 'object' &&
      val !== null &&
      typeof (val as { toMillis?: unknown }).toMillis === 'function')
  );
}

function isOptionalIdOrEmpty(val: unknown): boolean {
  return val === undefined || val === null || val === '' || (typeof val === 'string' && val.length <= 128 && ID_RE.test(val));
}

function getPassSchemaIssues(pass: Record<string, unknown>): string[] {
  const issues: string[] = [];
  for (const k of PASS_REQUIRED_KEYS) {
    if (!(k in pass) || pass[k] === undefined) {
      issues.push(`missing:${k}`);
    }
  }
  for (const k of Object.keys(pass)) {
    if (!PASS_ALLOWED_KEYS.has(k)) {
      issues.push(`extraKey:${k}`);
    }
  }
  if (typeof pass.id !== 'string' || pass.id.length > 128 || !ID_RE.test(pass.id)) issues.push('bad:id');
  if (typeof pass.passNumber !== 'string' || pass.passNumber.length < 4 || pass.passNumber.length > 40) {
    issues.push('bad:passNumber');
  }
  if (typeof pass.institutionId !== 'string' || pass.institutionId.length > 128 || !ID_RE.test(pass.institutionId)) {
    issues.push('bad:institutionId');
  }
  if (typeof pass.branchId !== 'string' || pass.branchId.length > 128 || !ID_RE.test(pass.branchId)) {
    issues.push('bad:branchId');
  }
  if (pass.branchCode !== 'CO') issues.push('bad:branchCode');
  if (typeof pass.academicYearId !== 'string' || pass.academicYearId.length > 128 || !ID_RE.test(pass.academicYearId)) {
    issues.push('bad:academicYearId');
  }
  if (typeof pass.semesterNumber !== 'number' || !Number.isInteger(pass.semesterNumber) || pass.semesterNumber < 1 || pass.semesterNumber > 6) {
    issues.push(`bad:semesterNumber(${String(pass.semesterNumber)})`);
  }
  if (pass.divisionName !== 'A' && pass.divisionName !== 'B') {
    issues.push(`bad:divisionName(${String(pass.divisionName)})`);
  }
  if (typeof pass.studentId !== 'string' || pass.studentId.length > 128 || !ID_RE.test(pass.studentId)) issues.push('bad:studentId');
  if (typeof pass.studentUid !== 'string' || pass.studentUid.length > 128 || !ID_RE.test(pass.studentUid)) issues.push('bad:studentUid');
  if (typeof pass.studentName !== 'string' || pass.studentName.length < 2 || pass.studentName.length > 120) {
    issues.push('bad:studentName');
  }
  if (typeof pass.rollNumber !== 'string' || pass.rollNumber.length < 1 || pass.rollNumber.length > 32) {
    issues.push('bad:rollNumber');
  }
  if (!isOptionalIdOrEmpty(pass.assignedTeacherUid)) issues.push('bad:assignedTeacherUid');
  if (!isOptionalIdOrEmpty(pass.hodUid)) issues.push('bad:hodUid');
  if (typeof pass.guardianId !== 'string' || pass.guardianId.length > 128 || !ID_RE.test(pass.guardianId)) {
    issues.push('bad:guardianId');
  }
  if (!isOptionalIdOrEmpty(pass.guardianUid)) issues.push('bad:guardianUid');
  if (typeof pass.guardianEmail !== 'string' || pass.guardianEmail.length < 5 || pass.guardianEmail.length > 160) {
    issues.push('bad:guardianEmail');
  }
  if (
    typeof pass.reasonCategory !== 'string' ||
    !['Medical', 'Family Emergency', 'Official Duty', 'Personal', 'Academic'].includes(pass.reasonCategory)
  ) {
    issues.push(`bad:reasonCategory(${String(pass.reasonCategory)})`);
  }
  if (typeof pass.reasonDetails !== 'string' || pass.reasonDetails.length < 5 || pass.reasonDetails.length > 500) {
    issues.push('bad:reasonDetails');
  }
  if (!isTimestampLike(pass.requestedExitAt)) issues.push('bad:requestedExitAt');
  if (!isTimestampLike(pass.expectedReturnAt)) issues.push('bad:expectedReturnAt');
  if (
    typeof pass.status !== 'string' ||
    ![
      'pending_teacher',
      'pending_hod',
      'pending_guardian',
      'approved_qr_ready',
      'exited',
      'completed',
      'rejected',
      'revoked',
      'expired',
    ].includes(pass.status)
  ) {
    issues.push(`bad:status(${String(pass.status)})`);
  }
  if (
    typeof pass.currentStage !== 'string' ||
    !['class_teacher', 'hod', 'guardian', 'qr_active', 'exited', 'closed'].includes(
      pass.currentStage
    )
  ) {
    issues.push(`bad:currentStage(${String(pass.currentStage)})`);
  }
  if (
    pass.rejectedByRole !== undefined &&
    pass.rejectedByRole !== null &&
    pass.rejectedByRole !== '' &&
    !['class_teacher', 'hod', 'guardian', 'super_admin'].includes(String(pass.rejectedByRole))
  ) {
    issues.push(`bad:rejectedByRole(${String(pass.rejectedByRole)})`);
  }
  if (
    pass.rejectionReason !== undefined &&
    pass.rejectionReason !== null &&
    (typeof pass.rejectionReason !== 'string' || pass.rejectionReason.length > 400)
  ) {
    issues.push('bad:rejectionReason');
  }
  if (!isOptionalIdOrEmpty(pass.qrTokenId)) issues.push('bad:qrTokenId');
  if (typeof pass.version !== 'number' || !Number.isInteger(pass.version) || pass.version < 1) {
    issues.push(`bad:version(${String(pass.version)})`);
  }
  if (typeof pass.lastActionByUid !== 'string' || pass.lastActionByUid.length > 128 || !ID_RE.test(pass.lastActionByUid)) {
    issues.push('bad:lastActionByUid');
  }
  if (!isTimestampLike(pass.createdAt)) issues.push('bad:createdAt');
  if (!isTimestampLike(pass.updatedAt)) issues.push('bad:updatedAt');
  return issues;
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

  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Your session has expired. Please sign in again.');
  }
  if (!currentUser.emailVerified) {
    throw new Error('Your email address must be verified before approving or rejecting requests.');
  }
  try {
    await currentUser.getIdToken(true);
  } catch {
    // Proceed with current cached token if refresh fails transiently
  }
  const effectiveActorUid = currentUser.uid;
  const effectiveActorEmail = currentUser.email || actorEmail;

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
  let resolvedActorNameForApproval = 'CampusGate User';
  let debugPassStatus = 'unknown';
  let debugPassStage = 'unknown';
  let debugUserRole = 'unknown';
  let debugUserStatus = 'unknown';
  let debugPassVersion: unknown = 'unknown';
  let debugSchemaIssues = 'none';
  let debugSemType = 'unknown';
  let debugVerType = 'unknown';
  let debugTxStep = 'read_pass';
  let debugGuardianMatch = 'n/a';
  let debugHasGuardianUid = 'n/a';
  let debugExtraPassMeta = '';

  const actorRef = doc(db, 'users', effectiveActorUid);
  const actorSnap = await getDoc(actorRef);
  if (!actorSnap.exists()) {
    throw new Error('Your user profile record was not found. Please sign out and sign in again.');
  }
  const actorData = actorSnap.data() as {
    role?: string;
    status?: string;
    fullName?: string;
    email?: string;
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

  const rawActorName = (
    actorName ||
    actorData.fullName ||
    currentUser.displayName ||
    effectiveActorEmail ||
    'CampusGate User'
  ).trim();
  const resolvedActorName = (rawActorName.length >= 2 ? rawActorName : 'CampusGate User').slice(
    0,
    120
  );
  resolvedActorNameForApproval = resolvedActorName;

  let approvedPassStudentId = '';
  let approvedPassStudentUid = '';

  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(passRef);
      if (!snap.exists()) {
        throw new Error('Gate pass request not found.');
      }
      const rawPass = snap.data() as Record<string, unknown>;
      const pass = rawPass as unknown as GatePassRequest;
      studentUid = pass.studentUid;
      studentName = pass.studentName;
      guardianEmail = pass.guardianEmail;
      guardianUid = pass.guardianUid || null;
      approvedPassStudentId = pass.studentId;
      approvedPassStudentUid = pass.studentUid;
      debugPassStatus = pass.status;
      debugPassStage = pass.currentStage;
      debugPassVersion = pass.version;
      debugSemType = typeof rawPass.semesterNumber;
      debugVerType = typeof rawPass.version;
      debugExtraPassMeta = `docIdMatch=${String(rawPass.id === passId)}, keys=${Object.keys(rawPass).length}, actorDocEmail=${String(actorData.email || '')}`;

      const schemaIssues = getPassSchemaIssues(rawPass);
      debugSchemaIssues = schemaIssues.length > 0 ? schemaIssues.join(',') : 'none';
      if (schemaIssues.length > 0) {
        throw new Error(
          `Gate pass record failed validation (${debugSchemaIssues}). Ask Super Admin to recreate or repair pass ${pass.passNumber || passId}.`
        );
      }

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
        if (pass.assignedTeacherUid && pass.assignedTeacherUid !== effectiveActorUid) {
          const taRef = doc(
            db,
            'teacherAssignments',
            `ta_sem${pass.semesterNumber}_${pass.divisionName}_${pass.academicYearId}`
          );
          const taSnap = await tx.get(taRef);
          const taData = taSnap.exists() ? taSnap.data() : null;
          if (!taData || !taData.active || taData.teacherUid !== effectiveActorUid) {
            throw new Error(
              `This gate pass is assigned to another Class Teacher for Sem ${pass.semesterNumber} Div ${pass.divisionName}.`
            );
          }
        }
        if (decision === 'approved') {
          debugTxStep = 'update_pass';
          tx.update(passRef, {
            status: 'pending_hod',
            currentStage: 'hod',
            assignedTeacherUid: effectiveActorUid,
            version: pass.version + 1,
            lastActionByUid: effectiveActorUid,
            updatedAt: now,
          });
        } else {
          debugTxStep = 'update_pass';
          tx.update(passRef, {
            status: 'rejected',
            currentStage: 'closed',
            assignedTeacherUid: effectiveActorUid,
            rejectedByRole: 'class_teacher',
            rejectionReason: remarks!.trim(),
            version: pass.version + 1,
            lastActionByUid: effectiveActorUid,
            updatedAt: now,
          });
        }
      } else if (actorRole === 'hod') {
        if (pass.status !== 'pending_hod' || pass.currentStage !== 'hod') {
          throw new Error('Pass is no longer awaiting HOD decision.');
        }
        if (decision === 'approved') {
          debugTxStep = 'update_pass';
          tx.update(passRef, {
            status: 'pending_guardian',
            currentStage: 'guardian',
            hodUid: effectiveActorUid,
            version: pass.version + 1,
            lastActionByUid: effectiveActorUid,
            updatedAt: now,
          });
        } else {
          debugTxStep = 'update_pass';
          tx.update(passRef, {
            status: 'rejected',
            currentStage: 'closed',
            hodUid: effectiveActorUid,
            rejectedByRole: 'hod',
            rejectionReason: remarks!.trim(),
            version: pass.version + 1,
            lastActionByUid: effectiveActorUid,
            updatedAt: now,
          });
        }
      } else if (actorRole === 'guardian') {
        if (pass.status !== 'pending_guardian' || pass.currentStage !== 'guardian') {
          throw new Error('Pass is no longer awaiting Parent/Guardian confirmation.');
        }
        const uidMatches = Boolean(pass.guardianUid && pass.guardianUid === effectiveActorUid);
        const emailMatches =
          typeof pass.guardianEmail === 'string' &&
          pass.guardianEmail.trim().toLowerCase() === effectiveActorEmail.trim().toLowerCase();
        debugHasGuardianUid = String(Boolean(pass.guardianUid));
        debugGuardianMatch = `${uidMatches ? 'uid' : ''}${uidMatches && emailMatches ? '+' : ''}${emailMatches ? 'email' : ''}` || 'none';
        if (!uidMatches && !emailMatches) {
          throw new Error('Only the linked Parent/Guardian can confirm this request.');
        }

        if (decision === 'approved') {
          if (!/^[a-f0-9]{64}$/.test(generatedHash) || !generatedTokenId) {
            throw new Error('Failed to generate valid cryptographic QR token hash.');
          }
          debugTxStep = 'update_pass';
          tx.update(passRef, {
            status: 'approved_qr_ready',
            currentStage: 'qr_active',
            guardianUid: effectiveActorUid,
            qrTokenId: generatedTokenId,
            version: pass.version + 1,
            lastActionByUid: effectiveActorUid,
            updatedAt: now,
          });
        } else {
          debugTxStep = 'update_pass';
          tx.update(passRef, {
            status: 'rejected',
            currentStage: 'closed',
            guardianUid: effectiveActorUid,
            rejectedByRole: 'guardian',
            rejectionReason: remarks!.trim(),
            version: pass.version + 1,
            lastActionByUid: effectiveActorUid,
            updatedAt: now,
          });
        }
      }
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
      const diagError = new Error(
        `${error.message} [txStep=${debugTxStep}, actorRole=${actorRole}, decision=${decision}, remarksLen=${remarks ? remarks.trim().length : 0}, userRole=${debugUserRole}, userStatus=${debugUserStatus}, passStatus=${debugPassStatus}, passStage=${debugPassStage}, authMatch=${actorUid === effectiveActorUid}, emailVerified=${String(currentUser.emailVerified)}, passVersion=${String(debugPassVersion)}, expectedVersion=${String(expectedVersion)}, semType=${debugSemType}, verType=${debugVerType}, guardianMatch=${debugGuardianMatch}, hasGuardianUid=${debugHasGuardianUid}, passGuardianEmail=${guardianEmail}, actorEmail=${effectiveActorEmail}, qrTokenId=${generatedTokenId}, schemaIssues=${debugSchemaIssues}, ${debugExtraPassMeta}]`
      );
      handleFirestoreError(diagError, OperationType.UPDATE, `gatePassRequests/${passId}`);
    }
    throw error;
  }

  if (actorRole === 'guardian' && decision === 'approved') {
    const tokenRef = doc(db, 'gatePassTokens', generatedTokenId);
    const tokenNow = serverTimestamp();
    try {
      await setDoc(tokenRef, {
        id: generatedTokenId,
        passId,
        studentId: approvedPassStudentId,
        studentUid: approvedPassStudentUid,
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
        createdAt: tokenNow,
        updatedAt: tokenNow,
      });
    } catch (error) {
      if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
        const diagError = new Error(
          `${error.message} [txStep=set_token, actorRole=${actorRole}, decision=${decision}, userRole=${debugUserRole}, userStatus=${debugUserStatus}, authMatch=${actorUid === effectiveActorUid}, emailVerified=${String(currentUser.emailVerified)}, guardianMatch=${debugGuardianMatch}, hasGuardianUid=${debugHasGuardianUid}]`
        );
        handleFirestoreError(diagError, OperationType.CREATE, `gatePassTokens/${generatedTokenId}`);
      }
      throw error;
    }
  }

  try {
    await setDoc(approvalRef, {
      id: approvalRef.id,
      passId,
      studentUid,
      guardianEmail: guardianEmail ? guardianEmail.toLowerCase() : null,
      stage: actorRole,
      decision,
      actorUid: effectiveActorUid,
      actorName: resolvedActorNameForApproval,
      actorRole,
      remarks: remarks?.trim() || null,
      expectedVersion,
      decidedAt: serverTimestamp(),
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
      handleFirestoreError(error, OperationType.CREATE, `gatePassApprovals/${approvalRef.id}`);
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
    actorUid: effectiveActorUid,
    actorRole,
    actorEmail: effectiveActorEmail,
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
  const effectiveStudentUid = auth.currentUser?.uid || params.studentUid;
  const effectiveStudentEmail = auth.currentUser?.email || params.studentEmail;

  try {
    const existingToken = await getDoc(tokenRef);
    if (!existingToken.exists()) {
      const passSnap = await getDoc(doc(db, 'gatePassRequests', params.passId));
      if (!passSnap.exists()) {
        throw new Error('Gate pass request not found.');
      }
      const passData = passSnap.data() as GatePassRequest;
      if (passData.status !== 'approved_qr_ready' || passData.qrTokenId !== params.tokenId) {
        throw new Error('QR token record not found or pass is not ready.');
      }
      const now = serverTimestamp();
      await setDoc(tokenRef, {
        id: params.tokenId,
        passId: params.passId,
        studentId: passData.studentId,
        studentUid: passData.studentUid,
        tokenHash: newHash,
        status: 'active',
        exitUsed: false,
        returnUsed: false,
        expiresAt: Timestamp.fromMillis(Date.now() + 180 * 60 * 1000),
        exitedAt: null,
        returnedAt: null,
        revokedAt: null,
        revokedByUid: null,
        revocationReason: null,
        createdAt: now,
        updatedAt: now,
      });
    } else {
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
    }
  } catch (error) {
    if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
      handleFirestoreError(error, OperationType.UPDATE, `gatePassTokens/${params.tokenId}`);
    }
    throw error;
  }

  const qrPayload = formatQrPayload(params.tokenId, rawToken);
  saveEphemeralQrSecret(params.passId, qrPayload);

  await recordAuditLog({
    actorUid: effectiveStudentUid,
    actorRole: 'student',
    actorEmail: effectiveStudentEmail,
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

  const currentUser = auth.currentUser;
  const effectiveGuardUid = currentUser?.uid || params.guardUid;
  const rawGuardName = (
    params.guardName ||
    currentUser?.displayName ||
    currentUser?.email ||
    'Security Guard'
  ).trim();
  const safeGuardName = (rawGuardName.length >= 2 ? rawGuardName : 'Security Guard').slice(0, 120);
  const effectiveGuardEmail = currentUser?.email || params.guardEmail;

  const parsed = parseQrPayload(params.qrPayload);
  if (!parsed) {
    const failMovRef = doc(collection(db, 'gateMovements'));
    try {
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
          guardUid: effectiveGuardUid,
          guardName: safeGuardName,
          scanResult: 'rejected_invalid',
          remarks: 'Malformed QR payload scanned at gate',
          expectedReturnAt: null,
          actualTime: serverTimestamp(),
          isLateReturn: false,
          createdAt: serverTimestamp(),
        })
        .commit();
    } catch (error) {
      if (error instanceof Error && error.message.includes('Missing or insufficient permissions')) {
        handleFirestoreError(error, OperationType.CREATE, `gateMovements/${failMovRef.id}`);
      }
      throw error;
    }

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
          guardUid: effectiveGuardUid,
          guardName: safeGuardName,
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
          guardUid: effectiveGuardUid,
          guardName: safeGuardName,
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
          lastActionByUid: effectiveGuardUid,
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
          guardUid: effectiveGuardUid,
          guardName: safeGuardName,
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
          lastActionByUid: effectiveGuardUid,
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
          guardUid: effectiveGuardUid,
          guardName: safeGuardName,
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
      actorUid: effectiveGuardUid,
      actorRole: 'security_guard',
      actorEmail: effectiveGuardEmail,
      action: isExit ? 'GATE_EXIT_VERIFIED' : 'GATE_RETURN_VERIFIED',
      targetCollection: 'gatePassRequests',
      targetId: outcome.passId,
      details: outcome.message,
      severity: outcome.isLateReturn ? 'warning' : 'info',
    });
  } else {
    await recordAuditLog({
      actorUid: effectiveGuardUid,
      actorRole: 'security_guard',
      actorEmail: effectiveGuardEmail,
      action: 'GATE_SCAN_REJECTED',
      targetCollection: 'gatePassTokens',
      targetId: parsed.tokenId,
      details: `${outcome.scanResult}: ${outcome.message}`,
      severity: 'security',
    });
  }

  return outcome;
}
