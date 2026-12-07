import React, { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { QrCode, Send } from 'lucide-react';
import { createGatePassSchema, type CreateGatePassInput } from '../lib/validation';
import { submitGatePassRequest } from '../services/gatePassService';
import type {
  AttendanceRecord,
  GatePassApproval,
  GatePassRequest,
  GuardianRecord,
  StudentGuardianLink,
  StudentRecord,
  SystemSettings,
  TeacherAssignment,
} from '../types/campusgate';
import { ApprovalQueueTable } from './ApprovalQueueTable';
import { QrPassModal } from './QrPassModal';

interface StudentPortalPanelProps {
  studentUid: string;
  studentEmail: string;
  studentName: string;
  studentRecord: StudentRecord | undefined;
  guardianLink: StudentGuardianLink | undefined;
  teacherAssignments: TeacherAssignment[];
  gatePasses: GatePassRequest[];
  approvals: GatePassApproval[];
  attendance: AttendanceRecord[];
  settings: SystemSettings | null;
}

export const StudentPortalPanel: React.FC<StudentPortalPanelProps> = ({
  studentUid,
  studentEmail,
  studentName,
  studentRecord,
  guardianLink,
  teacherAssignments,
  gatePasses,
  approvals,
  attendance,
  settings,
}) => {
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [activeQrPass, setActiveQrPass] = useState<GatePassRequest | null>(null);

  const nowLocal = new Date(Date.now() + 15 * 60 * 1000);
  const returnLocal = new Date(Date.now() + 3 * 60 * 60 * 1000);
  const toInputStr = (d: Date) =>
    new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateGatePassInput>({
    resolver: zodResolver(createGatePassSchema),
    defaultValues: {
      reasonCategory: 'Medical',
      requestedExitAt: toInputStr(nowLocal),
      expectedReturnAt: toInputStr(returnLocal),
    },
  });

  const activePass = gatePasses.find(
    (p) => p.status === 'approved_qr_ready' || p.status === 'exited'
  );
  const liveActiveQrPass = activeQrPass
    ? gatePasses.find((p) => p.id === activeQrPass.id) || activeQrPass
    : null;

  const onSubmitPass = async (values: CreateGatePassInput) => {
    setFeedback(null);
    if (!studentRecord || !guardianLink) {
      setFeedback({
        type: 'err',
        text: 'Your student profile or linked Parent/Guardian record is missing. Contact your Class Teacher.',
      });
      return;
    }

    const assignedTeacher = teacherAssignments.find(
      (ta) =>
        ta.active &&
        ta.semesterNumber === studentRecord.semesterNumber &&
        ta.divisionName === studentRecord.divisionName &&
        ta.academicYearId === studentRecord.academicYearId
    );

    const syntheticGuardian: GuardianRecord = {
      id: guardianLink.guardianId,
      uid: guardianLink.guardianUid || null,
      fullName: 'Linked Guardian',
      email: guardianLink.guardianEmail,
      phone: '',
      relation: guardianLink.relation,
      activationStatus: 'active',
      createdByUid: studentUid,
      createdAt: studentRecord.createdAt,
      updatedAt: studentRecord.updatedAt,
    };

    try {
      const passId = await submitGatePassRequest({
        student: studentRecord,
        guardian: syntheticGuardian,
        studentUid,
        input: values,
        assignedTeacherUid: assignedTeacher?.teacherUid || null,
        settings,
      });
      setFeedback({
        type: 'ok',
        text: `Gate pass request (${passId}) submitted to your Class Teacher.`,
      });
      reset({
        reasonCategory: 'Medical',
        reasonDetails: '',
        requestedExitAt: toInputStr(new Date(Date.now() + 15 * 60 * 1000)),
        expectedReturnAt: toInputStr(new Date(Date.now() + 3 * 60 * 60 * 1000)),
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to submit gate pass.',
      });
    }
  };

  return (
    <div className="space-y-6">
      {activePass && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-mono text-emerald-800 dark:text-emerald-300">
              {activePass.passNumber} · Approved by Teacher, HOD &amp; Parent
            </p>
            <h3 className="text-base font-semibold text-emerald-950 dark:text-emerald-100 mt-0.5">
              {activePass.status === 'exited'
                ? 'Gate Pass Active — Present QR on Return'
                : 'Your QR Gate Pass is Ready'}
            </h3>
            <p className="text-xs text-emerald-800 dark:text-emerald-300 mt-0.5">
              {activePass.status === 'exited'
                ? 'You have exited campus. Present this same QR code to the Security Guard when returning.'
                : 'Present this QR code to the Security Guard at the main gate.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveQrPass(activePass)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium min-h-[44px]"
          >
            <QrCode className="w-4 h-4" />
            Open QR Pass
          </button>
        </div>
      )}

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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit(onSubmitPass)}
          className="lg:col-span-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
        >
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Request New Gate Pass
            </h3>
            {studentRecord && (
              <p className="text-xs text-slate-500 mt-0.5">
                {studentRecord.rollNumber} · Computer Technology Sem {studentRecord.semesterNumber}{' '}
                Div {studentRecord.divisionName}
              </p>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Reason Category
            </label>
            <select
              {...register('reasonCategory')}
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
            >
              <option value="Medical">Medical</option>
              <option value="Family Emergency">Family Emergency</option>
              <option value="Official Duty">Official Duty</option>
              <option value="Academic">Academic</option>
              <option value="Personal">Personal</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Detailed Reason
            </label>
            <textarea
              {...register('reasonDetails')}
              rows={3}
              placeholder="Explain why you need to leave campus..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm"
            />
            {errors.reasonDetails && (
              <p className="text-xs text-red-600 mt-1">{errors.reasonDetails.message}</p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Requested Exit Time
              </label>
              <input
                type="datetime-local"
                {...register('requestedExitAt')}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Expected Return Time
              </label>
              <input
                type="datetime-local"
                {...register('expectedReturnAt')}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono"
              />
              {errors.expectedReturnAt && (
                <p className="text-xs text-red-600 mt-1">{errors.expectedReturnAt.message}</p>
              )}
            </div>
          </div>

          <button
            type="submit"
            disabled={isSubmitting || !studentRecord || !guardianLink}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium hover:bg-slate-800 disabled:opacity-50 min-h-[44px]"
          >
            <Send className="w-4 h-4" />
            {isSubmitting ? 'Submitting...' : 'Submit to Class Teacher'}
          </button>
        </form>

        <div className="lg:col-span-7 space-y-6">
          <ApprovalQueueTable
            title="My Gate Pass History"
            passes={gatePasses}
            approvals={approvals}
            actorUid={studentUid}
            actorName={studentName}
            actorEmail={studentEmail}
            actorRole="student"
          />

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Recent Class Attendance ({attendance.length})
            </h3>
            {attendance.length === 0 ? (
              <p className="text-sm text-slate-500">No attendance entries recorded yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {attendance.slice(0, 8).map((rec) => (
                  <div key={rec.id} className="py-2 flex items-center justify-between text-sm">
                    <span className="font-mono text-xs text-slate-600 dark:text-slate-300">
                      {rec.date}
                    </span>
                    <span className="text-xs font-medium uppercase">{rec.status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {liveActiveQrPass && (
        <QrPassModal
          pass={liveActiveQrPass}
          studentUid={studentUid}
          studentEmail={studentEmail}
          canRotate={liveActiveQrPass.status === 'approved_qr_ready'}
          onClose={() => setActiveQrPass(null)}
        />
      )}
    </div>
  );
};
