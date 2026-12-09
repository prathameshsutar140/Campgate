import type { Timestamp } from 'firebase/firestore';

export type ActiveUserRole =
  | 'super_admin'
  | 'hod'
  | 'class_teacher'
  | 'student'
  | 'security_guard';

export const ACTIVE_ROLES: ActiveUserRole[] = [
  'super_admin',
  'hod',
  'class_teacher',
  'student',
  'security_guard',
];

export type UserRole = ActiveUserRole | 'guardian';

export const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  hod: 'HOD (Computer Tech)',
  class_teacher: 'Class Teacher',
  student: 'Student',
  guardian: 'Parent / Guardian (Removed)',
  security_guard: 'Security Guard',
};

export type DivisionName = 'A' | 'B';
export type SemesterNumber = 1 | 2 | 3 | 4 | 5 | 6;

export type GatePassStatus =
  | 'pending_teacher'
  | 'pending_hod'
  | 'pending_guardian'
  | 'approved_qr_ready'
  | 'exited'
  | 'completed'
  | 'rejected'
  | 'revoked'
  | 'expired';

export type GatePassStage =
  | 'class_teacher'
  | 'hod'
  | 'guardian'
  | 'qr_active'
  | 'exited'
  | 'closed';

export type ReasonCategory =
  | 'Medical'
  | 'Family Emergency'
  | 'Official Duty'
  | 'Personal'
  | 'Academic';

export type NotificationEventType =
  | 'request_submitted'
  | 'teacher_approved'
  | 'teacher_rejected'
  | 'hod_approved'
  | 'hod_rejected'
  | 'guardian_confirmed'
  | 'guardian_rejected'
  | 'qr_generated'
  | 'pass_revoked'
  | 'exit_confirmed'
  | 'return_confirmed';

export interface Institution {
  id: string;
  name: string;
  code: string;
  city: string;
  state: string;
  country: string;
  active: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface AcademicYear {
  id: string;
  institutionId: string;
  label: string;
  isCurrent: boolean;
  startDate: string;
  endDate: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface Branch {
  id: string;
  institutionId: string;
  name: string;
  code: 'CO';
  hodUid?: string | null;
  active: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface Semester {
  id: string;
  branchId: string;
  number: SemesterNumber;
  label: string;
  active: boolean;
  createdAt: Timestamp;
}

export interface Division {
  id: string;
  semesterId: string;
  branchId: string;
  semesterNumber: SemesterNumber;
  name: DivisionName;
  academicYearId: string;
  active: boolean;
  createdAt: Timestamp;
}

export interface AppUser {
  uid: string;
  email: string;
  fullName: string;
  phone?: string;
  role: UserRole;
  branchCode: 'CO';
  status: 'active' | 'suspended' | 'pending_activation';
  invitationId?: string;
  fcmTokens?: string[];
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface Invitation {
  id: string;
  email: string;
  role: Exclude<UserRole, 'super_admin'>;
  fullName: string;
  phone?: string;
  studentId?: string | null;
  guardianId?: string | null;
  tokenHash: string;
  status: 'pending' | 'claimed' | 'revoked' | 'expired';
  issuedByUid: string;
  expiresAt: Timestamp;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface StudentRecord {
  id: string;
  uid?: string | null;
  institutionId: string;
  branchId: string;
  branchCode: 'CO';
  academicYearId: string;
  semesterNumber: SemesterNumber;
  divisionName: DivisionName;
  rollNumber: string;
  enrollmentNo: string;
  fullName: string;
  email: string;
  phone: string;
  guardianIds: string[];
  activationStatus: 'invited' | 'active' | 'suspended';
  createdByUid: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface GuardianRecord {
  id: string;
  uid?: string | null;
  fullName: string;
  email: string;
  phone: string;
  relation: 'Father' | 'Mother' | 'Guardian';
  address?: string;
  activationStatus: 'invited' | 'active' | 'suspended';
  createdByUid: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface StudentGuardianLink {
  id: string;
  studentId: string;
  studentUid?: string | null;
  studentEmail?: string | null;
  guardianId: string;
  guardianUid?: string | null;
  guardianEmail: string;
  relation: 'Father' | 'Mother' | 'Guardian';
  isPrimary: boolean;
  verified: boolean;
  createdByUid: string;
  createdAt: Timestamp;
}

export interface TeacherAssignment {
  id: string;
  teacherUid: string;
  teacherName: string;
  teacherEmail: string;
  branchId: string;
  branchCode: 'CO';
  semesterNumber: SemesterNumber;
  divisionName: DivisionName;
  academicYearId: string;
  active: boolean;
  assignedByUid: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface GatePassRequest {
  id: string;
  passNumber: string;
  institutionId: string;
  branchId: string;
  branchCode: 'CO';
  academicYearId: string;
  semesterNumber: SemesterNumber;
  divisionName: DivisionName;
  studentId: string;
  studentUid: string;
  studentName: string;
  rollNumber: string;
  assignedTeacherUid?: string | null;
  hodUid?: string | null;
  guardianId: string;
  guardianUid?: string | null;
  guardianEmail: string;
  reasonCategory: ReasonCategory;
  reasonDetails: string;
  requestedExitAt: Timestamp;
  expectedReturnAt: Timestamp;
  status: GatePassStatus;
  currentStage: GatePassStage;
  rejectedByRole?: 'class_teacher' | 'hod' | 'guardian' | 'super_admin' | null;
  rejectionReason?: string | null;
  qrTokenId?: string | null;
  version: number;
  lastActionByUid: string;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface GatePassApproval {
  id: string;
  passId: string;
  studentUid: string;
  guardianEmail?: string | null;
  stage: 'class_teacher' | 'hod' | 'guardian';
  decision: 'approved' | 'rejected';
  actorUid: string;
  actorName: string;
  actorRole: 'class_teacher' | 'hod' | 'guardian';
  remarks?: string | null;
  expectedVersion: number;
  decidedAt: Timestamp;
}

export interface GatePassToken {
  id: string;
  passId: string;
  studentId: string;
  studentUid: string;
  tokenHash: string;
  status: 'active' | 'exited' | 'used' | 'revoked' | 'expired';
  exitUsed: boolean;
  returnUsed: boolean;
  expiresAt: Timestamp;
  exitedAt?: Timestamp | null;
  returnedAt?: Timestamp | null;
  revokedAt?: Timestamp | null;
  revokedByUid?: string | null;
  revocationReason?: string | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface GateMovement {
  id: string;
  passId?: string | null;
  tokenId?: string | null;
  studentId?: string | null;
  studentUid?: string | null;
  studentName?: string | null;
  rollNumber?: string | null;
  semesterNumber?: SemesterNumber | null;
  divisionName?: DivisionName | null;
  movementType: 'exit' | 'return' | 'invalid_attempt';
  guardUid: string;
  guardName: string;
  scanResult:
    | 'valid_exit'
    | 'valid_return'
    | 'rejected_invalid'
    | 'rejected_expired'
    | 'rejected_revoked'
    | 'rejected_duplicate'
    | 'rejected_return_before_exit';
  remarks?: string | null;
  expectedReturnAt?: Timestamp | null;
  actualTime?: Timestamp | null;
  isLateReturn: boolean;
  createdAt: Timestamp;
}

export interface AttendanceRecord {
  id: string;
  studentId: string;
  studentUid?: string | null;
  studentName: string;
  rollNumber: string;
  branchCode: 'CO';
  semesterNumber: SemesterNumber;
  divisionName: DivisionName;
  academicYearId: string;
  date: string;
  status: 'present' | 'absent' | 'excused_gate_pass';
  markedByUid: string;
  remarks?: string | null;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface AppNotification {
  id: string;
  recipientUid?: string | null;
  recipientEmail?: string | null;
  recipientRole: UserRole;
  passId?: string | null;
  eventType: NotificationEventType;
  title: string;
  body: string;
  read: boolean;
  createdAt: Timestamp;
}

export interface NotificationDelivery {
  id: string;
  notificationId: string;
  recipientUid?: string | null;
  channel: 'in_app' | 'fcm_web_push' | 'sms' | 'email';
  status: 'delivered' | 'queued' | 'failed' | 'unconfigured';
  providerMessage?: string | null;
  createdAt: Timestamp;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorRole: string;
  actorEmail?: string | null;
  action: string;
  targetCollection: string;
  targetId: string;
  details?: string | null;
  severity: 'info' | 'warning' | 'security';
  createdAt: Timestamp;
}

export interface SystemSettings {
  id: string;
  institutionName: string;
  departmentName: string;
  departmentCode: 'CO';
  qrExpiryMinutes: number;
  maxDailyPassesPerStudent: number;
  allowSameDayReturnOnly: boolean;
  lateReturnGraceMinutes: number;
  appCheckEnforced: boolean;
  smsProviderConfigured: boolean;
  emailProviderConfigured: boolean;
  updatedByUid: string;
  updatedAt: Timestamp;
}
