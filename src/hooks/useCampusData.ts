import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import { BRANCH_CODE, INSTITUTION_ID } from '../lib/validation';
import type {
  AcademicYear,
  AppNotification,
  AppUser,
  AttendanceRecord,
  AuditLog,
  GateMovement,
  GatePassApproval,
  GatePassRequest,
  GatePassToken,
  GuardianRecord,
  Invitation,
  StudentGuardianLink,
  StudentRecord,
  SystemSettings,
  TeacherAssignment,
} from '../types/campusgate';

export interface CampusDataState {
  loading: boolean;
  academicYears: AcademicYear[];
  systemSettings: SystemSettings | null;
  users: AppUser[];
  invitations: Invitation[];
  students: StudentRecord[];
  guardians: GuardianRecord[];
  studentGuardians: StudentGuardianLink[];
  teacherAssignments: TeacherAssignment[];
  gatePasses: GatePassRequest[];
  approvals: GatePassApproval[];
  tokens: GatePassToken[];
  movements: GateMovement[];
  attendance: AttendanceRecord[];
  notifications: AppNotification[];
  auditLogs: AuditLog[];
}

const EMPTY_CAMPUS_DATA: Omit<CampusDataState, 'loading'> = {
  academicYears: [],
  systemSettings: null,
  users: [],
  invitations: [],
  students: [],
  guardians: [],
  studentGuardians: [],
  teacherAssignments: [],
  gatePasses: [],
  approvals: [],
  tokens: [],
  movements: [],
  attendance: [],
  notifications: [],
  auditLogs: [],
};

function sortPassesNewestFirst(passes: GatePassRequest[]): GatePassRequest[] {
  return [...passes].sort(
    (a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)
  );
}

export function useCampusData(appUser: AppUser | null): CampusDataState {
  const [state, setState] = useState<CampusDataState>({
    loading: true,
    ...EMPTY_CAMPUS_DATA,
  });

  useEffect(() => {
    if (!appUser) {
      setState({ loading: false, ...EMPTY_CAMPUS_DATA });
      return;
    }

    setState({ loading: true, ...EMPTY_CAMPUS_DATA });

    const unsubs: Unsubscribe[] = [];
    const role = appUser.role;
    const uid = appUser.uid;
    const email = (auth.currentUser?.email || appUser.email).trim().toLowerCase();

    const sub = <T,>(
      path: string,
      q: ReturnType<typeof query> | ReturnType<typeof collection>,
      setter: (items: T[]) => void
    ) => {
      unsubs.push(
        onSnapshot(
          q,
          (snap) => {
            const list = snap.docs.map((d) => d.data() as T);
            setter(list);
          },
          (err) => handleFirestoreError(err, OperationType.LIST, path)
        )
      );
    };

    // Shared configuration subscriptions for verified signed-in users
    sub<AcademicYear>(
      'academicYears',
      query(collection(db, 'academicYears'), where('institutionId', '==', INSTITUTION_ID)),
      (academicYears) => setState((s) => ({ ...s, academicYears }))
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'systemSettings', 'default'),
        (snap) => {
          setState((s) => ({
            ...s,
            systemSettings: snap.exists() ? (snap.data() as SystemSettings) : null,
          }));
        },
        (err) => handleFirestoreError(err, OperationType.GET, 'systemSettings/default')
      )
    );

    sub<TeacherAssignment>(
      'teacherAssignments',
      query(collection(db, 'teacherAssignments'), where('branchCode', '==', BRANCH_CODE)),
      (teacherAssignments) => setState((s) => ({ ...s, teacherAssignments }))
    );

    if (role === 'super_admin' || role === 'hod' || role === 'class_teacher') {
      sub<AppUser>('users', collection(db, 'users'), (users) =>
        setState((s) => ({ ...s, users }))
      );
      sub<Invitation>('invitations', collection(db, 'invitations'), (invitations) =>
        setState((s) => ({ ...s, invitations }))
      );
      sub<StudentRecord>('students', collection(db, 'students'), (students) =>
        setState((s) => ({ ...s, students }))
      );
      sub<GuardianRecord>('guardians', collection(db, 'guardians'), (guardians) =>
        setState((s) => ({ ...s, guardians }))
      );
      sub<StudentGuardianLink>(
        'studentGuardians',
        collection(db, 'studentGuardians'),
        (studentGuardians) => setState((s) => ({ ...s, studentGuardians }))
      );
      sub<GatePassRequest>('gatePassRequests', collection(db, 'gatePassRequests'), (gatePasses) =>
        setState((s) => ({ ...s, gatePasses: sortPassesNewestFirst(gatePasses), loading: false }))
      );
      sub<GatePassApproval>(
        'gatePassApprovals',
        collection(db, 'gatePassApprovals'),
        (approvals) => setState((s) => ({ ...s, approvals }))
      );
      sub<GatePassToken>('gatePassTokens', collection(db, 'gatePassTokens'), (tokens) =>
        setState((s) => ({ ...s, tokens }))
      );
      sub<GateMovement>('gateMovements', collection(db, 'gateMovements'), (movements) =>
        setState((s) => ({ ...s, movements }))
      );
      sub<AttendanceRecord>('attendanceRecords', collection(db, 'attendanceRecords'), (attendance) =>
        setState((s) => ({ ...s, attendance }))
      );

      if (role === 'super_admin') {
        sub<AppNotification>('notifications', collection(db, 'notifications'), (notifications) =>
          setState((s) => ({ ...s, notifications }))
        );
      } else {
        sub<AppNotification>(
          'notifications',
          query(collection(db, 'notifications'), where('recipientUid', '==', uid)),
          (notifications) => setState((s) => ({ ...s, notifications }))
        );
      }

      if (role === 'super_admin' || role === 'hod') {
        sub<AuditLog>('auditLogs', collection(db, 'auditLogs'), (auditLogs) =>
          setState((s) => ({ ...s, auditLogs }))
        );
      }
    } else if (role === 'student') {
      sub<StudentRecord>(
        'students',
        query(collection(db, 'students'), where('email', '==', email)),
        (students) => setState((s) => ({ ...s, students }))
      );
      sub<StudentGuardianLink>(
        'studentGuardians',
        query(collection(db, 'studentGuardians'), where('studentUid', '==', uid)),
        (studentGuardians) => setState((s) => ({ ...s, studentGuardians }))
      );
      sub<GatePassRequest>(
        'gatePassRequests',
        query(collection(db, 'gatePassRequests'), where('studentUid', '==', uid)),
        (gatePasses) =>
          setState((s) => ({ ...s, gatePasses: sortPassesNewestFirst(gatePasses), loading: false }))
      );
      sub<GatePassApproval>(
        'gatePassApprovals',
        query(collection(db, 'gatePassApprovals'), where('studentUid', '==', uid)),
        (approvals) => setState((s) => ({ ...s, approvals }))
      );
      sub<GatePassToken>(
        'gatePassTokens',
        query(collection(db, 'gatePassTokens'), where('studentUid', '==', uid)),
        (tokens) => setState((s) => ({ ...s, tokens }))
      );
      sub<GateMovement>(
        'gateMovements',
        query(collection(db, 'gateMovements'), where('studentUid', '==', uid)),
        (movements) => setState((s) => ({ ...s, movements }))
      );
      sub<AttendanceRecord>(
        'attendanceRecords',
        query(collection(db, 'attendanceRecords'), where('studentUid', '==', uid)),
        (attendance) => setState((s) => ({ ...s, attendance }))
      );
      sub<AppNotification>(
        'notifications',
        query(collection(db, 'notifications'), where('recipientUid', '==', uid)),
        (notifications) => setState((s) => ({ ...s, notifications }))
      );
    } else if (role === 'guardian') {
      sub<StudentGuardianLink>(
        'studentGuardians',
        query(collection(db, 'studentGuardians'), where('guardianEmail', '==', email)),
        (studentGuardians) => setState((s) => ({ ...s, studentGuardians }))
      );
      sub<GatePassRequest>(
        'gatePassRequests',
        query(collection(db, 'gatePassRequests'), where('guardianEmail', '==', email)),
        (gatePasses) =>
          setState((s) => ({ ...s, gatePasses: sortPassesNewestFirst(gatePasses), loading: false }))
      );
      sub<GatePassApproval>(
        'gatePassApprovals',
        query(collection(db, 'gatePassApprovals'), where('guardianEmail', '==', email)),
        (approvals) => setState((s) => ({ ...s, approvals }))
      );
      sub<AppNotification>(
        'notifications',
        query(collection(db, 'notifications'), where('recipientEmail', '==', email)),
        (notifications) => setState((s) => ({ ...s, notifications }))
      );
    } else if (role === 'security_guard') {
      sub<GatePassRequest>(
        'gatePassRequests',
        query(
          collection(db, 'gatePassRequests'),
          where('status', 'in', ['approved_qr_ready', 'exited', 'completed'])
        ),
        (gatePasses) =>
          setState((s) => ({ ...s, gatePasses: sortPassesNewestFirst(gatePasses), loading: false }))
      );
      sub<GateMovement>('gateMovements', collection(db, 'gateMovements'), (movements) =>
        setState((s) => ({ ...s, movements }))
      );
      sub<AppNotification>(
        'notifications',
        query(collection(db, 'notifications'), where('recipientUid', '==', uid)),
        (notifications) => setState((s) => ({ ...s, notifications }))
      );
    }

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [appUser]);

  return state;
}
