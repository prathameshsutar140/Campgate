import React from 'react';
import { CheckCircle2, Circle, X, XCircle } from 'lucide-react';
import type { GatePassApproval, GatePassRequest } from '../types/campusgate';
import { formatTimestamp, StatusLabel } from './StatusText';

interface PassTimelineModalProps {
  pass: GatePassRequest;
  approvals: GatePassApproval[];
  onClose: () => void;
}

export const PassTimelineModal: React.FC<PassTimelineModalProps> = ({
  pass,
  approvals,
  onClose,
}) => {
  const passApprovals = approvals.filter((a) => a.passId === pass.id);
  const teacherDecision = passApprovals.find((a) => a.stage === 'class_teacher');
  const hodDecision = passApprovals.find((a) => a.stage === 'hod');
  const guardianDecision = passApprovals.find((a) => a.stage === 'guardian');

  const steps = [
    {
      title: '01. Student Request Submitted',
      subtitle: `${pass.studentName} (${pass.rollNumber}) · ${pass.reasonCategory}`,
      state: 'done' as const,
      detail: formatTimestamp(pass.createdAt),
    },
    {
      title: '02. Class Teacher Review',
      subtitle: teacherDecision
        ? `${teacherDecision.decision.toUpperCase()} by ${teacherDecision.actorName}`
        : 'Pending assigned Class Teacher',
      state:
        teacherDecision?.decision === 'rejected'
          ? ('rejected' as const)
          : teacherDecision?.decision === 'approved'
          ? ('done' as const)
          : pass.status === 'pending_teacher'
          ? ('current' as const)
          : ('pending' as const),
      detail: teacherDecision?.remarks || (teacherDecision ? formatTimestamp(teacherDecision.decidedAt) : '—'),
    },
    {
      title: '03. HOD (Computer Technology) Review',
      subtitle: hodDecision
        ? `${hodDecision.decision.toUpperCase()} by ${hodDecision.actorName}`
        : 'Pending HOD review',
      state:
        hodDecision?.decision === 'rejected'
          ? ('rejected' as const)
          : hodDecision?.decision === 'approved'
          ? ('done' as const)
          : pass.status === 'pending_hod'
          ? ('current' as const)
          : ('pending' as const),
      detail: hodDecision?.remarks || (hodDecision ? formatTimestamp(hodDecision.decidedAt) : '—'),
    },
    {
      title: '04. Parent / Guardian Confirmation',
      subtitle: guardianDecision
        ? `${guardianDecision.decision.toUpperCase()} by ${guardianDecision.actorName}`
        : `Linked Guardian: ${pass.guardianEmail}`,
      state:
        guardianDecision?.decision === 'rejected'
          ? ('rejected' as const)
          : guardianDecision?.decision === 'approved'
          ? ('done' as const)
          : pass.status === 'pending_guardian'
          ? ('current' as const)
          : ('pending' as const),
      detail: guardianDecision?.remarks || (guardianDecision ? formatTimestamp(guardianDecision.decidedAt) : '—'),
    },
    {
      title: '05. Secure QR Issued & Gate Verification',
      subtitle:
        pass.status === 'completed'
          ? 'Exit & Return verified at campus gate'
          : pass.status === 'exited'
          ? 'Student exited campus · Return pending'
          : pass.status === 'approved_qr_ready'
          ? 'Opaque QR pass active for Security Guard scan'
          : pass.status === 'revoked'
          ? 'Pass revoked before exit'
          : 'Issued only after all 3 approvals',
      state:
        pass.status === 'completed'
          ? ('done' as const)
          : pass.status === 'revoked'
          ? ('rejected' as const)
          : pass.status === 'approved_qr_ready' || pass.status === 'exited'
          ? ('current' as const)
          : ('pending' as const),
      detail: `Version #${pass.version}`,
    },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-mono text-slate-500">
              <span>{pass.passNumber}</span>
              <span>·</span>
              <span>Sem {pass.semesterNumber} Div {pass.divisionName}</span>
            </div>
            <h3 className="text-lg font-semibold text-slate-900 dark:text-white mt-1">
              Sequential Approval Timeline
            </h3>
            <div className="mt-1.5">
              <StatusLabel status={pass.status} />
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="text-sm text-slate-700 dark:text-slate-300 space-y-1">
          <p>
            <span className="font-medium text-slate-900 dark:text-white">Reason:</span>{' '}
            {pass.reasonDetails}
          </p>
          <p className="text-xs text-slate-500 tabular-nums">
            Requested Exit: {formatTimestamp(pass.requestedExitAt)} · Expected Return:{' '}
            {formatTimestamp(pass.expectedReturnAt)}
          </p>
        </div>

        <div className="space-y-4">
          {steps.map((step) => (
            <div
              key={step.title}
              className="flex items-start gap-3 pb-3 border-b border-slate-100 dark:border-slate-800 last:border-b-0"
            >
              <div className="mt-0.5 shrink-0">
                {step.state === 'done' && (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                )}
                {step.state === 'rejected' && (
                  <XCircle className="w-5 h-5 text-red-600 dark:text-red-400" />
                )}
                {step.state === 'current' && (
                  <Circle className="w-5 h-5 text-blue-600 dark:text-blue-400 fill-blue-100 dark:fill-blue-950" />
                )}
                {step.state === 'pending' && (
                  <Circle className="w-5 h-5 text-slate-300 dark:text-slate-700" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-slate-900 dark:text-white">
                  {step.title}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  {step.subtitle}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {step.detail}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
