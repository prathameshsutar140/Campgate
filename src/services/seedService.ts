import {
  doc,
  getDoc,
  serverTimestamp,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  BRANCH_CODE,
  BRANCH_ID,
  DEPARTMENT_NAME,
  INSTITUTION_ID,
  INSTITUTION_NAME,
} from '../lib/validation';
import { sha256Hex } from '../lib/crypto';
import type { DivisionName, SemesterNumber } from '../types/campusgate';
import { recordAuditLog } from './auditService';

export async function seedInstitutionalBaseline(
  actorUid: string,
  actorEmail: string
): Promise<boolean> {
  const instRef = doc(db, 'institutions', INSTITUTION_ID);
  const existing = await getDoc(instRef);
  if (existing.exists()) {
    return false;
  }

  const batch = writeBatch(db);
  const now = serverTimestamp();

  batch.set(instRef, {
    id: INSTITUTION_ID,
    name: INSTITUTION_NAME,
    code: 'SESP-SOLAPUR',
    city: 'Solapur',
    state: 'Maharashtra',
    country: 'India',
    active: true,
    createdAt: now,
    updatedAt: now,
  });

  const ayId = 'ay_2026_27';
  batch.set(doc(db, 'academicYears', ayId), {
    id: ayId,
    institutionId: INSTITUTION_ID,
    label: '2026-27',
    isCurrent: true,
    startDate: '2026-07-01',
    endDate: '2027-05-31',
    createdAt: now,
    updatedAt: now,
  });

  batch.set(doc(db, 'branches', BRANCH_ID), {
    id: BRANCH_ID,
    institutionId: INSTITUTION_ID,
    name: DEPARTMENT_NAME,
    code: BRANCH_CODE,
    hodUid: null,
    active: true,
    createdAt: now,
    updatedAt: now,
  });

  const semesters: SemesterNumber[] = [1, 2, 3, 4, 5, 6];
  const divisions: DivisionName[] = ['A', 'B'];

  for (const sem of semesters) {
    const semId = `sem_${sem}`;
    batch.set(doc(db, 'semesters', semId), {
      id: semId,
      branchId: BRANCH_ID,
      number: sem,
      label: `Semester ${sem}`,
      active: true,
      createdAt: now,
    });
    for (const div of divisions) {
      const divId = `div_${sem}_${div}`;
      batch.set(doc(db, 'divisions', divId), {
        id: divId,
        semesterId: semId,
        branchId: BRANCH_ID,
        semesterNumber: sem,
        name: div,
        academicYearId: ayId,
        active: true,
        createdAt: now,
      });
    }
  }

  batch.set(doc(db, 'systemSettings', 'default'), {
    id: 'default',
    institutionName: INSTITUTION_NAME,
    departmentName: DEPARTMENT_NAME,
    departmentCode: BRANCH_CODE,
    qrExpiryMinutes: 180,
    maxDailyPassesPerStudent: 2,
    allowSameDayReturnOnly: true,
    lateReturnGraceMinutes: 15,
    appCheckEnforced: false,
    smsProviderConfigured: false,
    emailProviderConfigured: false,
    updatedByUid: actorUid,
    updatedAt: now,
  });

  try {
    await batch.commit();
    await recordAuditLog({
      actorUid,
      actorRole: 'super_admin',
      actorEmail,
      action: 'SEED_INSTITUTIONAL_BASELINE',
      targetCollection: 'institutions',
      targetId: INSTITUTION_ID,
      details:
        'Initialized SES Polytechnic College, Solapur (Computer Technology Semesters 1-6, Divisions A & B).',
      severity: 'info',
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'institutions/ses_polytechnic_solapur');
  }
}

export async function seedFictionalCollegeDataset(
  actorUid: string,
  actorEmail: string
): Promise<void> {
  await seedInstitutionalBaseline(actorUid, actorEmail);

  const sampleStudents: Array<{
    id: string;
    fullName: string;
    email: string;
    phone: string;
    rollNumber: string;
    enrollmentNo: string;
    semesterNumber: SemesterNumber;
    divisionName: DivisionName;
    guardianId: string;
    guardianName: string;
    guardianEmail: string;
    guardianPhone: string;
    guardianRelation: 'Father' | 'Mother' | 'Guardian';
  }> = [
    {
      id: 'stu_co_1a_01',
      fullName: 'Aarav Deshmukh',
      email: 'aarav.deshmukh@sespoly.edu.in',
      phone: '+91-9823011001',
      rollNumber: 'CO1A01',
      enrollmentNo: '2601200101',
      semesterNumber: 1,
      divisionName: 'A',
      guardianId: 'grd_co_1a_01',
      guardianName: 'Rajesh Deshmukh',
      guardianEmail: 'rajesh.deshmukh@example.com',
      guardianPhone: '+91-9823099001',
      guardianRelation: 'Father',
    },
    {
      id: 'stu_co_2b_04',
      fullName: 'Sneha Kulkarni',
      email: 'sneha.kulkarni@sespoly.edu.in',
      phone: '+91-9823011002',
      rollNumber: 'CO2B04',
      enrollmentNo: '2501200204',
      semesterNumber: 2,
      divisionName: 'B',
      guardianId: 'grd_co_2b_04',
      guardianName: 'Sunita Kulkarni',
      guardianEmail: 'sunita.kulkarni@example.com',
      guardianPhone: '+91-9823099002',
      guardianRelation: 'Mother',
    },
    {
      id: 'stu_co_3a_12',
      fullName: 'Rohan Patil',
      email: 'rohan.patil@sespoly.edu.in',
      phone: '+91-9823011003',
      rollNumber: 'CO3A12',
      enrollmentNo: '2401200312',
      semesterNumber: 3,
      divisionName: 'A',
      guardianId: 'grd_co_3a_12',
      guardianName: 'Vijay Patil',
      guardianEmail: 'vijay.patil@example.com',
      guardianPhone: '+91-9823099003',
      guardianRelation: 'Father',
    },
    {
      id: 'stu_co_4b_07',
      fullName: 'Priya Jadhav',
      email: 'priya.jadhav@sespoly.edu.in',
      phone: '+91-9823011004',
      rollNumber: 'CO4B07',
      enrollmentNo: '2401200407',
      semesterNumber: 4,
      divisionName: 'B',
      guardianId: 'grd_co_4b_07',
      guardianName: 'Meena Jadhav',
      guardianEmail: 'meena.jadhav@example.com',
      guardianPhone: '+91-9823099004',
      guardianRelation: 'Mother',
    },
    {
      id: 'stu_co_5a_19',
      fullName: 'Omkar Shinde',
      email: 'omkar.shinde@sespoly.edu.in',
      phone: '+91-9823011005',
      rollNumber: 'CO5A19',
      enrollmentNo: '2301200519',
      semesterNumber: 5,
      divisionName: 'A',
      guardianId: 'grd_co_5a_19',
      guardianName: 'Prakash Shinde',
      guardianEmail: 'prakash.shinde@example.com',
      guardianPhone: '+91-9823099005',
      guardianRelation: 'Father',
    },
    {
      id: 'stu_co_6b_22',
      fullName: 'Tanvi Joshi',
      email: 'tanvi.joshi@sespoly.edu.in',
      phone: '+91-9823011006',
      rollNumber: 'CO6B22',
      enrollmentNo: '2301200622',
      semesterNumber: 6,
      divisionName: 'B',
      guardianId: 'grd_co_6b_22',
      guardianName: 'Anil Joshi',
      guardianEmail: 'anil.joshi@example.com',
      guardianPhone: '+91-9823099006',
      guardianRelation: 'Guardian',
    },
  ];

  const batch = writeBatch(db);
  const now = serverTimestamp();
  const todayStr = new Date().toISOString().slice(0, 10);

  for (const s of sampleStudents) {
    batch.set(doc(db, 'guardians', s.guardianId), {
      id: s.guardianId,
      uid: null,
      fullName: s.guardianName,
      email: s.guardianEmail,
      phone: s.guardianPhone,
      relation: s.guardianRelation,
      address: 'Solapur, Maharashtra',
      activationStatus: 'invited',
      createdByUid: actorUid,
      createdAt: now,
      updatedAt: now,
    });

    batch.set(doc(db, 'students', s.id), {
      id: s.id,
      uid: null,
      institutionId: INSTITUTION_ID,
      branchId: BRANCH_ID,
      branchCode: BRANCH_CODE,
      academicYearId: 'ay_2026_27',
      semesterNumber: s.semesterNumber,
      divisionName: s.divisionName,
      rollNumber: s.rollNumber,
      enrollmentNo: s.enrollmentNo,
      fullName: s.fullName,
      email: s.email,
      phone: s.phone,
      guardianIds: [s.guardianId],
      activationStatus: 'invited',
      createdByUid: actorUid,
      createdAt: now,
      updatedAt: now,
    });

    batch.set(doc(db, 'studentGuardians', `link_${s.id}`), {
      id: `link_${s.id}`,
      studentId: s.id,
      studentUid: null,
      studentEmail: s.email.toLowerCase(),
      guardianId: s.guardianId,
      guardianUid: null,
      guardianEmail: s.guardianEmail,
      relation: s.guardianRelation,
      isPrimary: true,
      verified: true,
      createdByUid: actorUid,
      createdAt: now,
    });

    batch.set(doc(db, 'attendanceRecords', `att_${todayStr}_${s.id}`), {
      id: `att_${todayStr}_${s.id}`,
      studentId: s.id,
      studentUid: null,
      studentName: s.fullName,
      rollNumber: s.rollNumber,
      branchCode: BRANCH_CODE,
      semesterNumber: s.semesterNumber,
      divisionName: s.divisionName,
      academicYearId: 'ay_2026_27',
      date: todayStr,
      status: 'present',
      markedByUid: actorUid,
      remarks: 'Morning attendance roll call',
      createdAt: now,
      updatedAt: now,
    });
  }

  // Sample fictional gate passes covering workflow stages
  const exitTs = Timestamp.fromMillis(Date.now() + 30 * 60 * 1000);
  const returnTs = Timestamp.fromMillis(Date.now() + 3 * 60 * 60 * 1000);
  const pastExitTs = Timestamp.fromMillis(Date.now() - 2 * 60 * 60 * 1000);
  const pastReturnTs = Timestamp.fromMillis(Date.now() - 30 * 60 * 1000);

  const samplePasses = [
    {
      id: 'pass_seed_001',
      passNumber: 'CG-CO-2026-001',
      student: sampleStudents[0],
      reasonCategory: 'Medical',
      reasonDetails: 'Dental clinic follow-up appointment near Civil Lines, Solapur.',
      status: 'pending_teacher',
      currentStage: 'class_teacher',
      requestedExitAt: exitTs,
      expectedReturnAt: returnTs,
    },
    {
      id: 'pass_seed_002',
      passNumber: 'CG-CO-2026-002',
      student: sampleStudents[2],
      reasonCategory: 'Official Duty',
      reasonDetails: 'MSBTE state-level technical hackathon document submission.',
      status: 'pending_hod',
      currentStage: 'hod',
      requestedExitAt: exitTs,
      expectedReturnAt: returnTs,
    },
    {
      id: 'pass_seed_003',
      passNumber: 'CG-CO-2026-003',
      student: sampleStudents[4],
      reasonCategory: 'Family Emergency',
      reasonDetails: 'Urgent family bank verification with father in Solapur.',
      status: 'pending_guardian',
      currentStage: 'guardian',
      requestedExitAt: exitTs,
      expectedReturnAt: returnTs,
    },
    {
      id: 'pass_seed_004',
      passNumber: 'CG-CO-2026-004',
      student: sampleStudents[3],
      reasonCategory: 'Academic',
      reasonDetails: 'Reference project hardware pickup from Solapur electronics market.',
      status: 'exited',
      currentStage: 'exited',
      requestedExitAt: pastExitTs,
      expectedReturnAt: pastReturnTs,
    },
  ];

  for (const p of samplePasses) {
    batch.set(doc(db, 'gatePassRequests', p.id), {
      id: p.id,
      passNumber: p.passNumber,
      institutionId: INSTITUTION_ID,
      branchId: BRANCH_ID,
      branchCode: BRANCH_CODE,
      academicYearId: 'ay_2026_27',
      semesterNumber: p.student.semesterNumber,
      divisionName: p.student.divisionName,
      studentId: p.student.id,
      studentUid: p.student.id,
      studentName: p.student.fullName,
      rollNumber: p.student.rollNumber,
      assignedTeacherUid: null,
      hodUid: null,
      guardianId: p.student.guardianId,
      guardianUid: null,
      guardianEmail: p.student.guardianEmail,
      reasonCategory: p.reasonCategory,
      reasonDetails: p.reasonDetails,
      requestedExitAt: p.requestedExitAt,
      expectedReturnAt: p.expectedReturnAt,
      status: p.status,
      currentStage: p.currentStage,
      rejectedByRole: null,
      rejectionReason: null,
      qrTokenId: p.id === 'pass_seed_004' ? 'tok_seed_004' : null,
      version: 1,
      lastActionByUid: actorUid,
      createdAt: now,
      updatedAt: now,
    });
  }

  const seedTokenHash = await sha256Hex('seed-demo-token-004-do-not-use-in-prod');
  batch.set(doc(db, 'gatePassTokens', 'tok_seed_004'), {
    id: 'tok_seed_004',
    passId: 'pass_seed_004',
    studentId: sampleStudents[3].id,
    studentUid: sampleStudents[3].id,
    tokenHash: seedTokenHash,
    status: 'exited',
    exitUsed: true,
    returnUsed: false,
    expiresAt: Timestamp.fromMillis(Date.now() + 4 * 60 * 60 * 1000),
    exitedAt: pastExitTs,
    returnedAt: null,
    revokedAt: null,
    revokedByUid: null,
    revocationReason: null,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(doc(db, 'gateMovements', 'mov_seed_004'), {
    id: 'mov_seed_004',
    passId: 'pass_seed_004',
    tokenId: 'tok_seed_004',
    studentId: sampleStudents[3].id,
    studentUid: sampleStudents[3].id,
    studentName: sampleStudents[3].fullName,
    rollNumber: sampleStudents[3].rollNumber,
    semesterNumber: sampleStudents[3].semesterNumber,
    divisionName: sampleStudents[3].divisionName,
    movementType: 'exit',
    guardUid: actorUid,
    guardName: 'Main Gate Security',
    scanResult: 'valid_exit',
    remarks: 'Seeded exit record for late-return monitoring',
    expectedReturnAt: pastReturnTs,
    actualTime: pastExitTs,
    isLateReturn: false,
    createdAt: now,
  });

  try {
    await batch.commit();
    await recordAuditLog({
      actorUid,
      actorRole: 'super_admin',
      actorEmail,
      action: 'SEED_FICTIONAL_DATASET',
      targetCollection: 'students',
      targetId: 'batch_seed',
      details: 'Seeded 6 fictional Computer Technology students, guardians, attendance, and sample gate passes.',
      severity: 'info',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'students/batch_seed');
  }
}
