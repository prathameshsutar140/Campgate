import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  formatQrPayload,
  generateOpaqueTokenHex,
  parseQrPayload,
  sha256Hex,
} from '../lib/crypto';
import {
  approvalDecisionSchema,
  createGatePassSchema,
  createStudentSchema,
  validateCsvStudentRows,
} from '../lib/validation';
import { ROLE_LABELS } from '../types/campusgate';

describe('CampusGate RBAC & Role Constraints', () => {
  it('defines exactly six roles and excludes Principal', () => {
    const roles = Object.keys(ROLE_LABELS);
    expect(roles).toHaveLength(6);
    expect(roles).toEqual([
      'super_admin',
      'hod',
      'class_teacher',
      'student',
      'guardian',
      'security_guard',
    ]);
    expect(roles).not.toContain('principal');
  });
});

describe('QR Token Cryptography & Payload Safety', () => {
  it('generates opaque hex tokens and valid SHA-256 hashes without PII', async () => {
    const raw = generateOpaqueTokenHex(32);
    expect(raw).toMatch(/^[a-f0-9]{64}$/);
    const hash = await sha256Hex(raw);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(hash).not.toBe(raw);

    const payload = formatQrPayload('tok_12345', raw);
    expect(payload).toBe(`CG1.tok_12345.${raw}`);
    expect(payload).not.toContain('Aarav');
    expect(payload).not.toContain('CO1A01');

    const parsed = parseQrPayload(payload);
    expect(parsed).toEqual({ tokenId: 'tok_12345', rawToken: raw });
  });

  it('rejects tampered or malformed QR payloads', () => {
    expect(parseQrPayload('INVALID_STRING')).toBeNull();
    expect(parseQrPayload('CG1.tok_123.short')).toBeNull();
    expect(parseQrPayload('CG2.tok_123.' + 'a'.repeat(64))).toBeNull();
  });
});

describe('Student, CSV Import & Gate Pass Validation', () => {
  it('validates individual student creation and rejects invalid semesters/divisions', () => {
    const ok = createStudentSchema.safeParse({
      fullName: 'Aarav Deshmukh',
      email: 'aarav@sespoly.edu.in',
      phone: '+91-9823011001',
      rollNumber: 'CO3A01',
      enrollmentNo: '2401200301',
      semesterNumber: 3,
      divisionName: 'A',
      academicYearId: 'ay_2026_27',
      guardianName: 'Rajesh Deshmukh',
      guardianEmail: 'rajesh@example.com',
      guardianPhone: '+91-9823099001',
      guardianRelation: 'Father',
    });
    expect(ok.success).toBe(true);

    const badSem = createStudentSchema.safeParse({
      ...ok.data,
      semesterNumber: 7,
    });
    expect(badSem.success).toBe(false);

    const badDiv = createStudentSchema.safeParse({
      ...ok.data,
      divisionName: 'C',
    });
    expect(badDiv.success).toBe(false);
  });

  it('detects duplicate roll numbers during CSV import', () => {
    const existing = new Set(['CO1A01']);
    const result = validateCsvStudentRows(
      [
        {
          fullName: 'Duplicate Student',
          email: 'dup@sespoly.edu.in',
          phone: '+91-9800000001',
          rollNumber: 'CO1A01',
          enrollmentNo: '2601200101',
          semesterNumber: '1',
          divisionName: 'A',
          guardianName: 'Parent One',
          guardianEmail: 'parent1@example.com',
          guardianPhone: '+91-9800000002',
          guardianRelation: 'Father',
        },
        {
          fullName: 'Fresh Student',
          email: 'fresh@sespoly.edu.in',
          phone: '+91-9800000003',
          rollNumber: 'CO1A02',
          enrollmentNo: '2601200102',
          semesterNumber: '1',
          divisionName: 'A',
          guardianName: 'Parent Two',
          guardianEmail: 'parent2@example.com',
          guardianPhone: '+91-9800000004',
          guardianRelation: 'Mother',
        },
      ],
      existing,
      'ay_2026_27'
    );
    expect(result.valid).toHaveLength(1);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].reason).toContain('Duplicate roll number');
  });

  it('enforces return time after exit time and mandatory rejection reasons', () => {
    const badTime = createGatePassSchema.safeParse({
      reasonCategory: 'Medical',
      reasonDetails: 'Clinic visit in Solapur city',
      requestedExitAt: '2026-12-02T14:00',
      expectedReturnAt: '2026-12-02T12:00',
    });
    expect(badTime.success).toBe(false);

    const badReject = approvalDecisionSchema.safeParse({
      decision: 'rejected',
      remarks: 'no',
    });
    expect(badReject.success).toBe(false);
  });
});

describe('Firestore Security Rules Hardening Verification', () => {
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

  it('contains default deny catch-all and excludes principal role', () => {
    expect(rulesText).toContain('allow read, write: if false;');
    expect(rulesText).not.toContain("'principal'");
  });

  it('enforces optimistic version locking, sequential stages, and return-after-exit', () => {
    expect(rulesText).toContain('incoming().version == existing().version + 1');
    expect(rulesText).toContain("existing().status == 'pending_teacher'");
    expect(rulesText).toContain("existing().status == 'pending_hod'");
    expect(rulesText).toContain("existing().status == 'pending_guardian'");
    expect(rulesText).toContain('existing().exitUsed == true');
    expect(rulesText).toContain('existing().returnUsed == false');
  });

  it('keeps auditLogs and gateMovements append-only', () => {
    expect(rulesText).toMatch(/match \/auditLogs\/\{logId\}[\s\S]*allow update, delete: if false;/);
    expect(rulesText).toMatch(/match \/gateMovements\/\{movementId\}[\s\S]*allow update, delete: if false;/);
  });

  it('allows verified guardians to confirm linked passes and read pass approvals', () => {
    expect(rulesText).toContain('isGuardianForPass(existing())');
    expect(rulesText).toMatch(
      /match \/gatePassApprovals\/\{approvalId\}[\s\S]*matchesAuthEmail\(existing\(\)\.guardianEmail\)/
    );
  });
});
