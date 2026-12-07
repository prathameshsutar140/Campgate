import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import Papa from 'papaparse';
import { CheckCircle2, FileSpreadsheet, UserPlus } from 'lucide-react';
import {
  createStudentSchema,
  validateCsvStudentRows,
  type CreateStudentInput,
} from '../lib/validation';
import {
  assignTeacherToClass,
  bulkCreateStudentsFromValidatedRows,
  createStudentAndInvitation,
  markClassAttendance,
} from '../services/academicService';
import type {
  AcademicYear,
  AppUser,
  AttendanceRecord,
  DivisionName,
  SemesterNumber,
  StudentRecord,
  TeacherAssignment,
  UserRole,
} from '../types/campusgate';

interface StudentGuardianManagerProps {
  actorUid: string;
  actorRole: UserRole;
  actorEmail: string;
  academicYears: AcademicYear[];
  students: StudentRecord[];
  users: AppUser[];
  teacherAssignments: TeacherAssignment[];
  attendance: AttendanceRecord[];
}

export const StudentGuardianManager: React.FC<StudentGuardianManagerProps> = ({
  actorUid,
  actorRole,
  actorEmail,
  academicYears,
  students,
  users,
  teacherAssignments,
  attendance,
}) => {
  const defaultAy = academicYears.find((a) => a.isCurrent)?.id || academicYears[0]?.id || 'ay_2026_27';
  const [tab, setTab] = useState<'students' | 'csv' | 'attendance' | 'assignments'>('students');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [csvPreview, setCsvPreview] = useState<{
    valid: CreateStudentInput[];
    errors: { row: number; reason: string; rollNumber?: string }[];
  } | null>(null);
  const [importing, setImporting] = useState(false);
  const [selectedTeacherUid, setSelectedTeacherUid] = useState('');
  const [assignSem, setAssignSem] = useState<SemesterNumber>(1);
  const [assignDiv, setAssignDiv] = useState<DivisionName>('A');
  const [attDate, setAttDate] = useState(() => new Date().toISOString().slice(0, 10));

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateStudentInput>({
    resolver: zodResolver(createStudentSchema) as never,
    defaultValues: {
      semesterNumber: 1,
      divisionName: 'A',
      academicYearId: defaultAy,
      guardianRelation: 'Father',
    },
  });

  const onCreateStudent = async (values: CreateStudentInput) => {
    setFeedback(null);
    try {
      const res = await createStudentAndInvitation(values, actorUid, actorRole, actorEmail);
      setFeedback({
        type: 'ok',
        text: `Student ${values.rollNumber} created & activation invitations issued (Student Invite: ${res.studentInviteId}, Guardian Invite: ${res.guardianInviteId}).`,
      });
      reset({
        semesterNumber: values.semesterNumber,
        divisionName: values.divisionName,
        academicYearId: values.academicYearId,
        guardianRelation: 'Father',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to create student.',
      });
    }
  };

  const handleCsvUpload = (file: File) => {
    setFeedback(null);
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (result) => {
        const existingRolls = new Set(students.map((s) => s.rollNumber));
        const validated = validateCsvStudentRows(result.data, existingRolls, defaultAy);
        setCsvPreview(validated);
      },
      error: (err) => {
        setFeedback({ type: 'err', text: err.message });
      },
    });
  };

  const handleCommitCsv = async () => {
    if (!csvPreview || csvPreview.valid.length === 0) return;
    setImporting(true);
    setFeedback(null);
    try {
      const count = await bulkCreateStudentsFromValidatedRows(
        csvPreview.valid,
        actorUid,
        actorRole,
        actorEmail
      );
      setFeedback({
        type: 'ok',
        text: `Imported ${count} students with linked guardians and secure invitations.`,
      });
      setCsvPreview(null);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Bulk CSV import failed.',
      });
    } finally {
      setImporting(false);
    }
  };

  const teacherUsers = users.filter((u) => u.role === 'class_teacher');
  const canAssignTeachers = actorRole === 'super_admin' || actorRole === 'hod';

  const handleAssignTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    const teacher = teacherUsers.find((t) => t.uid === selectedTeacherUid);
    if (!teacher) return;
    setFeedback(null);
    try {
      await assignTeacherToClass({
        teacherUid: teacher.uid,
        teacherName: teacher.fullName,
        teacherEmail: teacher.email,
        semesterNumber: assignSem,
        divisionName: assignDiv,
        academicYearId: defaultAy,
        actorUid,
        actorRole,
        actorEmail,
      });
      setFeedback({
        type: 'ok',
        text: `Assigned ${teacher.fullName} to Semester ${assignSem} Division ${assignDiv}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Assignment failed.',
      });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
        <button
          type="button"
          onClick={() => setTab('students')}
          className={`px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            tab === 'students'
              ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          Students &amp; Invitations ({students.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('csv')}
          className={`px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            tab === 'csv'
              ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          Bulk CSV Import
        </button>
        <button
          type="button"
          onClick={() => setTab('attendance')}
          className={`px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            tab === 'attendance'
              ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          Class Attendance
        </button>
        {canAssignTeachers && (
          <button
            type="button"
            onClick={() => setTab('assignments')}
            className={`px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              tab === 'assignments'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Teacher Assignments
          </button>
        )}
      </div>

      {feedback && (
        <div
          className={`rounded-xl border p-3.5 text-sm ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900 dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-200'
              : 'bg-red-50 border-red-200 text-red-900 dark:bg-red-950/30 dark:border-red-800 dark:text-red-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {tab === 'students' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Individual Student + Guardian Creation Form */}
          <form
            onSubmit={handleSubmit(onCreateStudent)}
            className="lg:col-span-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-slate-700 dark:text-slate-300" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Add Student &amp; Issue Invite
              </h3>
            </div>
            <p className="text-xs text-slate-500">
              Teachers never view or set student passwords. Invitations activate via verified Google/email sign-in.
            </p>

            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Student Full Name
                </label>
                <input
                  {...register('fullName')}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  placeholder="e.g. Aarav Deshmukh"
                />
                {errors.fullName && (
                  <p className="text-xs text-red-600 mt-1">{errors.fullName.message}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Roll Number
                </label>
                <input
                  {...register('rollNumber')}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                  placeholder="CO3A15"
                />
                {errors.rollNumber && (
                  <p className="text-xs text-red-600 mt-1">{errors.rollNumber.message}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Enrollment No
                </label>
                <input
                  {...register('enrollmentNo')}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono"
                  placeholder="2401200315"
                />
                {errors.enrollmentNo && (
                  <p className="text-xs text-red-600 mt-1">{errors.enrollmentNo.message}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Student Email
                </label>
                <input
                  {...register('email')}
                  type="email"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
                {errors.email && (
                  <p className="text-xs text-red-600 mt-1">{errors.email.message}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Student Phone
                </label>
                <input
                  {...register('phone')}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                  placeholder="+91-9823000000"
                />
                {errors.phone && (
                  <p className="text-xs text-red-600 mt-1">{errors.phone.message}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Semester (CO)
                </label>
                <select
                  {...register('semesterNumber')}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  {[1, 2, 3, 4, 5, 6].map((s) => (
                    <option key={s} value={s}>
                      Semester {s}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Division
                </label>
                <select
                  {...register('divisionName')}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  <option value="A">Division A</option>
                  <option value="B">Division B</option>
                </select>
              </div>

              <input type="hidden" {...register('academicYearId')} value={defaultAy} />

              <div className="col-span-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                  Linked Parent / Guardian Details
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Guardian Name
                </label>
                <input
                  {...register('guardianName')}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
                {errors.guardianName && (
                  <p className="text-xs text-red-600 mt-1">{errors.guardianName.message}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Relation
                </label>
                <select
                  {...register('guardianRelation')}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  <option value="Father">Father</option>
                  <option value="Mother">Mother</option>
                  <option value="Guardian">Guardian</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Guardian Email
                </label>
                <input
                  {...register('guardianEmail')}
                  type="email"
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
                {errors.guardianEmail && (
                  <p className="text-xs text-red-600 mt-1">{errors.guardianEmail.message}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Guardian Phone
                </label>
                <input
                  {...register('guardianPhone')}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
                {errors.guardianPhone && (
                  <p className="text-xs text-red-600 mt-1">{errors.guardianPhone.message}</p>
                )}
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-2.5 px-4 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium hover:bg-slate-800 disabled:opacity-50 min-h-[44px]"
            >
              {isSubmitting ? 'Creating & Issuing Invite...' : 'Create Student & Link Guardian'}
            </button>
          </form>

          {/* Student Roster */}
          <div className="lg:col-span-7 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Computer Technology Student Roster
              </h3>
            </div>
            <div className="overflow-x-auto max-h-[540px]">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                    <th className="py-3 px-4 font-medium">Roll No</th>
                    <th className="py-3 px-4 font-medium">Name</th>
                    <th className="py-3 px-4 font-medium">Class</th>
                    <th className="py-3 px-4 font-medium">Account Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {students.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-6 px-4 text-center text-slate-500">
                        No students registered yet. Add a student or import CSV.
                      </td>
                    </tr>
                  ) : (
                    students.map((s) => (
                      <tr key={s.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-4 font-mono text-xs">{s.rollNumber}</td>
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900 dark:text-white">
                            {s.fullName}
                          </div>
                          <div className="text-xs text-slate-500">{s.email}</div>
                        </td>
                        <td className="py-2.5 px-4 text-xs">
                          Sem {s.semesterNumber} · Div {s.divisionName}
                        </td>
                        <td className="py-2.5 px-4 text-xs font-medium">
                          {s.activationStatus === 'active' ? (
                            <span className="text-emerald-700 dark:text-emerald-400">Active</span>
                          ) : (
                            <span className="text-amber-700 dark:text-amber-400">
                              Invitation Pending
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'csv' && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5">
          <div className="flex items-start gap-3">
            <FileSpreadsheet className="w-5 h-5 text-slate-700 dark:text-slate-300 mt-0.5" />
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Bulk CSV Student &amp; Guardian Import
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Required headers: <code className="font-mono">fullName,email,phone,rollNumber,enrollmentNo,semesterNumber,divisionName,guardianName,guardianEmail,guardianPhone,guardianRelation</code>
              </p>
            </div>
          </div>

          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleCsvUpload(file);
            }}
            className="block w-full text-sm text-slate-600 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-slate-900 file:text-white hover:file:bg-slate-800"
          />

          {csvPreview && (
            <div className="space-y-4">
              <div className="flex items-center justify-between text-sm">
                <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                  Valid Rows: {csvPreview.valid.length}
                </span>
                <span className="text-red-600 dark:text-red-400 font-medium">
                  Rejected Rows: {csvPreview.errors.length}
                </span>
              </div>

              {csvPreview.errors.length > 0 && (
                <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50/50 dark:bg-red-950/20 p-3 space-y-1 max-h-40 overflow-y-auto">
                  {csvPreview.errors.map((e, i) => (
                    <p key={i} className="text-xs text-red-700 dark:text-red-300">
                      Row {e.row} ({e.rollNumber || 'N/A'}): {e.reason}
                    </p>
                  ))}
                </div>
              )}

              {csvPreview.valid.length > 0 && (
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => void handleCommitCsv()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-500 disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {importing
                    ? 'Importing...'
                    : `Import ${csvPreview.valid.length} Validated Students`}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'attendance' && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Class Attendance Log (Separate from Gate Movements)
              </h3>
              <p className="text-xs text-slate-500">
                Mark daily roll call independently from campus gate exits/returns.
              </p>
            </div>
            <input
              type="date"
              value={attDate}
              onChange={(e) => setAttDate(e.target.value)}
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs font-mono"
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                  <th className="py-3 px-3">Roll No</th>
                  <th className="py-3 px-3">Student</th>
                  <th className="py-3 px-3">Class</th>
                  <th className="py-3 px-3">Current Status ({attDate})</th>
                  <th className="py-3 px-3 text-right">Mark</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {students.map((s) => {
                  const rec = attendance.find(
                    (a) => a.studentId === s.id && a.date === attDate
                  );
                  return (
                    <tr key={s.id}>
                      <td className="py-2.5 px-3 font-mono text-xs">{s.rollNumber}</td>
                      <td className="py-2.5 px-3 font-medium">{s.fullName}</td>
                      <td className="py-2.5 px-3 text-xs">
                        Sem {s.semesterNumber} Div {s.divisionName}
                      </td>
                      <td className="py-2.5 px-3 text-xs font-medium">
                        {rec ? rec.status : 'Unmarked'}
                      </td>
                      <td className="py-2.5 px-3 text-right space-x-1.5 whitespace-nowrap">
                        {(['present', 'absent', 'excused_gate_pass'] as const).map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={async () => {
                              setFeedback(null);
                              try {
                                await markClassAttendance({
                                  studentId: s.id,
                                  studentUid: s.uid,
                                  studentName: s.fullName,
                                  rollNumber: s.rollNumber,
                                  semesterNumber: s.semesterNumber,
                                  divisionName: s.divisionName,
                                  academicYearId: s.academicYearId,
                                  date: attDate,
                                  status: st,
                                  actorUid,
                                });
                              } catch (err) {
                                setFeedback({
                                  type: 'err',
                                  text:
                                    err instanceof Error
                                      ? err.message
                                      : 'Failed to update class attendance.',
                                });
                              }
                            }}
                            className={`px-2.5 py-1 rounded text-xs font-medium border ${
                              rec?.status === st
                                ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900'
                                : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            {st === 'excused_gate_pass' ? 'Excused' : st}
                          </button>
                        ))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'assignments' && canAssignTeachers && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleAssignTeacher}
            className="lg:col-span-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Assign Class Teacher
            </h3>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Class Teacher User
              </label>
              <select
                value={selectedTeacherUid}
                onChange={(e) => setSelectedTeacherUid(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                required
              >
                <option value="">Select Class Teacher...</option>
                {teacherUsers.map((t) => (
                  <option key={t.uid} value={t.uid}>
                    {t.fullName} ({t.email})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Semester
                </label>
                <select
                  value={assignSem}
                  onChange={(e) => setAssignSem(Number(e.target.value) as SemesterNumber)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  {[1, 2, 3, 4, 5, 6].map((s) => (
                    <option key={s} value={s}>
                      Semester {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Division
                </label>
                <select
                  value={assignDiv}
                  onChange={(e) => setAssignDiv(e.target.value as DivisionName)}
                  className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                >
                  <option value="A">Division A</option>
                  <option value="B">Division B</option>
                </select>
              </div>
            </div>
            <button
              type="submit"
              disabled={!selectedTeacherUid}
              className="w-full py-2.5 px-4 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium disabled:opacity-50"
            >
              Save Assignment
            </button>
          </form>

          <div className="lg:col-span-7 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Active Class Teacher Mappings
            </h3>
            {teacherAssignments.length === 0 ? (
              <p className="text-sm text-slate-500">No class teacher assignments configured yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {teacherAssignments.map((ta) => (
                  <div key={ta.id} className="py-2.5 flex items-center justify-between">
                    <div>
                      <p className="text-sm font-medium text-slate-900 dark:text-white">
                        {ta.teacherName}
                      </p>
                      <p className="text-xs text-slate-500">{ta.teacherEmail}</p>
                    </div>
                    <span className="text-xs font-mono text-slate-700 dark:text-slate-300">
                      Sem {ta.semesterNumber} · Div {ta.divisionName}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
