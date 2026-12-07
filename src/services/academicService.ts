import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  BRANCH_CODE,
  BRANCH_ID,
  INSTITUTION_ID,
  type CreateStudentInput,
} from '../lib/validation';
import { generateOpaqueTokenHex, sha256Hex } from '../lib/crypto';
import type { DivisionName, SemesterNumber, UserRole } from '../types/campusgate';
import { recordAuditLog } from './auditService';

export async function createStudentAndInvitation(
  input: CreateStudentInput,
  actorUid: string,
  actorRole: UserRole,
  actorEmail: string
): Promise<{
  studentId: string;
  guardianId: string;
  studentInviteId: string;
  guardianInviteId: string;
}> {
  // Duplicate roll number check
  const dupSnap = await getDocs(
    query(
      collection(db, 'students'),
      where('rollNumber', '==', input.rollNumber),
      where('academicYearId', '==', input.academicYearId)
    )
  );
  if (!dupSnap.empty) {
    throw new Error(`Duplicate roll number "${input.rollNumber}" already exists in this academic year.`);
  }

  const batch = writeBatch(db);
  const now = serverTimestamp();
  const expiresAt = Timestamp.fromMillis(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const studentRef = doc(collection(db, 'students'));
  const guardianRef = doc(collection(db, 'guardians'));
  const linkRef = doc(collection(db, 'studentGuardians'));
  const stuInviteRef = doc(collection(db, 'invitations'));
  const grdInviteRef = doc(collection(db, 'invitations'));

  const stuTokenHash = await sha256Hex(generateOpaqueTokenHex(24));
  const grdTokenHash = await sha256Hex(generateOpaqueTokenHex(24));

  batch.set(guardianRef, {
    id: guardianRef.id,
    uid: null,
    fullName: input.guardianName,
    email: input.guardianEmail.toLowerCase(),
    phone: input.guardianPhone,
    relation: input.guardianRelation,
    address: 'Solapur, Maharashtra',
    activationStatus: 'invited',
    createdByUid: actorUid,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(studentRef, {
    id: studentRef.id,
    uid: null,
    institutionId: INSTITUTION_ID,
    branchId: BRANCH_ID,
    branchCode: BRANCH_CODE,
    academicYearId: input.academicYearId,
    semesterNumber: input.semesterNumber,
    divisionName: input.divisionName,
    rollNumber: input.rollNumber,
    enrollmentNo: input.enrollmentNo,
    fullName: input.fullName,
    email: input.email.toLowerCase(),
    phone: input.phone,
    guardianIds: [guardianRef.id],
    activationStatus: 'invited',
    createdByUid: actorUid,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(linkRef, {
    id: linkRef.id,
    studentId: studentRef.id,
    studentUid: null,
    studentEmail: input.email.toLowerCase(),
    guardianId: guardianRef.id,
    guardianUid: null,
    guardianEmail: input.guardianEmail.toLowerCase(),
    relation: input.guardianRelation,
    isPrimary: true,
    verified: true,
    createdByUid: actorUid,
    createdAt: now,
  });

  batch.set(stuInviteRef, {
    id: stuInviteRef.id,
    email: input.email.toLowerCase(),
    role: 'student',
    fullName: input.fullName,
    phone: input.phone,
    studentId: studentRef.id,
    guardianId: guardianRef.id,
    tokenHash: stuTokenHash,
    status: 'pending',
    issuedByUid: actorUid,
    expiresAt,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(grdInviteRef, {
    id: grdInviteRef.id,
    email: input.guardianEmail.toLowerCase(),
    role: 'guardian',
    fullName: input.guardianName,
    phone: input.guardianPhone,
    studentId: studentRef.id,
    guardianId: guardianRef.id,
    tokenHash: grdTokenHash,
    status: 'pending',
    issuedByUid: actorUid,
    expiresAt,
    createdAt: now,
    updatedAt: now,
  });

  try {
    await batch.commit();
    await recordAuditLog({
      actorUid,
      actorRole,
      actorEmail,
      action: 'CREATE_STUDENT_WITH_INVITATION',
      targetCollection: 'students',
      targetId: studentRef.id,
      details: `Created student ${input.rollNumber} (Sem ${input.semesterNumber} Div ${input.divisionName}) and linked guardian ${input.guardianEmail}.`,
      severity: 'info',
    });
    return {
      studentId: studentRef.id,
      guardianId: guardianRef.id,
      studentInviteId: stuInviteRef.id,
      guardianInviteId: grdInviteRef.id,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `students/${studentRef.id}`);
  }
}

export async function bulkCreateStudentsFromValidatedRows(
  rows: CreateStudentInput[],
  actorUid: string,
  actorRole: UserRole,
  actorEmail: string
): Promise<number> {
  let count = 0;
  for (const row of rows) {
    await createStudentAndInvitation(row, actorUid, actorRole, actorEmail);
    count += 1;
  }
  return count;
}

export async function issueStaffOrRoleInvitation(params: {
  email: string;
  fullName: string;
  phone?: string;
  role: Exclude<UserRole, 'super_admin'>;
  actorUid: string;
  actorEmail: string;
}): Promise<string> {
  const inviteRef = doc(collection(db, 'invitations'));
  const tokenHash = await sha256Hex(generateOpaqueTokenHex(24));
  const now = serverTimestamp();
  const expiresAt = Timestamp.fromMillis(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const batch = writeBatch(db);

  batch.set(inviteRef, {
    id: inviteRef.id,
    email: params.email.trim().toLowerCase(),
    role: params.role,
    fullName: params.fullName.trim(),
    phone: params.phone?.trim() || '',
    studentId: null,
    guardianId: null,
    tokenHash,
    status: 'pending',
    issuedByUid: params.actorUid,
    expiresAt,
    createdAt: now,
    updatedAt: now,
  });

  try {
    await batch.commit();
    await recordAuditLog({
      actorUid: params.actorUid,
      actorRole: 'super_admin',
      actorEmail: params.actorEmail,
      action: 'ISSUE_ROLE_INVITATION',
      targetCollection: 'invitations',
      targetId: inviteRef.id,
      details: `Issued ${params.role} invitation to ${params.email.toLowerCase()}`,
      severity: 'security',
    });
    return inviteRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `invitations/${inviteRef.id}`);
  }
}

export async function assignTeacherToClass(params: {
  teacherUid: string;
  teacherName: string;
  teacherEmail: string;
  semesterNumber: SemesterNumber;
  divisionName: DivisionName;
  academicYearId: string;
  actorUid: string;
  actorRole: UserRole;
  actorEmail: string;
}): Promise<void> {
  const assignmentId = `ta_sem${params.semesterNumber}_${params.divisionName}_${params.academicYearId}`;
  const ref = doc(db, 'teacherAssignments', assignmentId);
  const now = serverTimestamp();
  const batch = writeBatch(db);

  batch.set(ref, {
    id: assignmentId,
    teacherUid: params.teacherUid,
    teacherName: params.teacherName,
    teacherEmail: params.teacherEmail,
    branchId: BRANCH_ID,
    branchCode: BRANCH_CODE,
    semesterNumber: params.semesterNumber,
    divisionName: params.divisionName,
    academicYearId: params.academicYearId,
    active: true,
    assignedByUid: params.actorUid,
    createdAt: now,
    updatedAt: now,
  });

  try {
    await batch.commit();
    await recordAuditLog({
      actorUid: params.actorUid,
      actorRole: params.actorRole,
      actorEmail: params.actorEmail,
      action: 'ASSIGN_CLASS_TEACHER',
      targetCollection: 'teacherAssignments',
      targetId: assignmentId,
      details: `Assigned ${params.teacherName} to Sem ${params.semesterNumber} Div ${params.divisionName}`,
      severity: 'info',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `teacherAssignments/${assignmentId}`);
  }
}

export async function markClassAttendance(params: {
  studentId: string;
  studentUid?: string | null;
  studentName: string;
  rollNumber: string;
  semesterNumber: SemesterNumber;
  divisionName: DivisionName;
  academicYearId: string;
  date: string;
  status: 'present' | 'absent' | 'excused_gate_pass';
  remarks?: string;
  actorUid: string;
}): Promise<void> {
  const recordId = `att_${params.date}_${params.studentId}`;
  const ref = doc(db, 'attendanceRecords', recordId);
  const now = serverTimestamp();

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        status: params.status,
        remarks: params.remarks || null,
        markedByUid: params.actorUid,
        updatedAt: now,
      });
    } else {
      await setDoc(ref, {
        id: recordId,
        studentId: params.studentId,
        studentUid: params.studentUid || null,
        studentName: params.studentName,
        rollNumber: params.rollNumber,
        branchCode: BRANCH_CODE,
        semesterNumber: params.semesterNumber,
        divisionName: params.divisionName,
        academicYearId: params.academicYearId,
        date: params.date,
        status: params.status,
        markedByUid: params.actorUid,
        remarks: params.remarks || null,
        createdAt: now,
        updatedAt: now,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `attendanceRecords/${recordId}`);
  }
}
