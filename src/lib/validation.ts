import { z } from 'zod';

export const ID_PATTERN = /^[a-zA-Z0-9_\-]+$/;
export const ROLL_PATTERN = /^[a-zA-Z0-9_\-]+$/;
export const DATE_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

export const INSTITUTION_ID = 'ses_polytechnic_solapur';
export const BRANCH_ID = 'branch_co';
export const BRANCH_CODE = 'CO' as const;
export const INSTITUTION_NAME = 'SES Polytechnic College, Solapur';
export const DEPARTMENT_NAME = 'Computer Technology';

export const createStudentSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name required').max(120),
  email: z.string().trim().toLowerCase().email('Valid email required').max(160),
  phone: z.string().trim().min(7, 'Valid phone required').max(24),
  rollNumber: z
    .string()
    .trim()
    .min(1, 'Roll number required')
    .max(32)
    .regex(ROLL_PATTERN, 'Alphanumeric, hyphen, or underscore only'),
  enrollmentNo: z.string().trim().min(2, 'Enrollment no required').max(40),
  semesterNumber: z.coerce.number().int().min(1).max(6),
  divisionName: z.enum(['A', 'B']),
  academicYearId: z.string().trim().min(1).max(128).regex(ID_PATTERN),
  guardianName: z.string().trim().min(2, 'Guardian name required').max(120),
  guardianEmail: z.string().trim().toLowerCase().email('Valid guardian email required').max(160),
  guardianPhone: z.string().trim().min(7, 'Valid guardian phone required').max(24),
  guardianRelation: z.enum(['Father', 'Mother', 'Guardian']),
});

export type CreateStudentInput = z.infer<typeof createStudentSchema>;

export const createGatePassSchema = z
  .object({
    reasonCategory: z.enum([
      'Medical',
      'Family Emergency',
      'Official Duty',
      'Personal',
      'Academic',
    ]),
    reasonDetails: z
      .string()
      .trim()
      .min(5, 'Provide clear reason details (min 5 chars)')
      .max(500, 'Max 500 characters'),
    requestedExitAt: z.string().min(1, 'Exit date & time required'),
    expectedReturnAt: z.string().min(1, 'Expected return date & time required'),
  })
  .refine(
    (val) => {
      const exitMs = new Date(val.requestedExitAt).getTime();
      const returnMs = new Date(val.expectedReturnAt).getTime();
      return Number.isFinite(exitMs) && Number.isFinite(returnMs) && returnMs > exitMs;
    },
    {
      message: 'Expected return time must be after requested exit time',
      path: ['expectedReturnAt'],
    }
  );

export type CreateGatePassInput = z.infer<typeof createGatePassSchema>;

export const approvalDecisionSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  remarks: z.string().trim().max(400).optional(),
}).refine(
  (val) => val.decision === 'approved' || (val.remarks && val.remarks.length >= 3),
  {
    message: 'Rejection reason (min 3 characters) is required when rejecting',
    path: ['remarks'],
  }
);

export const systemSettingsSchema = z.object({
  qrExpiryMinutes: z.coerce.number().int().min(15).max(720),
  maxDailyPassesPerStudent: z.coerce.number().int().min(1).max(10),
  allowSameDayReturnOnly: z.boolean(),
  lateReturnGraceMinutes: z.coerce.number().int().min(0).max(180),
  appCheckEnforced: z.boolean(),
});

export function validateCsvStudentRows(
  rows: Record<string, string>[],
  existingRollNumbers: Set<string>,
  academicYearId: string
): {
  valid: CreateStudentInput[];
  errors: { row: number; reason: string; rollNumber?: string }[];
} {
  const valid: CreateStudentInput[] = [];
  const errors: { row: number; reason: string; rollNumber?: string }[] = [];
  const seenRolls = new Set(existingRollNumbers);

  rows.forEach((raw, idx) => {
    const rowNum = idx + 1;
    const mapped = {
      fullName: raw.fullName || raw.full_name || raw.name || '',
      email: raw.email || '',
      phone: raw.phone || '',
      rollNumber: raw.rollNumber || raw.roll_number || raw.roll || '',
      enrollmentNo: raw.enrollmentNo || raw.enrollment_no || raw.enrollment || '',
      semesterNumber: Number(raw.semesterNumber || raw.semester || 1),
      divisionName: (raw.divisionName || raw.division || 'A').toUpperCase(),
      academicYearId,
      guardianName: raw.guardianName || raw.guardian_name || '',
      guardianEmail: raw.guardianEmail || raw.guardian_email || '',
      guardianPhone: raw.guardianPhone || raw.guardian_phone || '',
      guardianRelation: raw.guardianRelation || raw.guardian_relation || 'Father',
    };

    const parsed = createStudentSchema.safeParse(mapped);
    if (!parsed.success) {
      errors.push({
        row: rowNum,
        rollNumber: mapped.rollNumber,
        reason: parsed.error.issues[0]?.message || 'Invalid row format',
      });
      return;
    }

    if (seenRolls.has(parsed.data.rollNumber)) {
      errors.push({
        row: rowNum,
        rollNumber: parsed.data.rollNumber,
        reason: `Duplicate roll number: ${parsed.data.rollNumber}`,
      });
      return;
    }
    seenRolls.add(parsed.data.rollNumber);
    valid.push(parsed.data);
  });

  return { valid, errors };
}
