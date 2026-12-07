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
  const passApprovals = [...approvals]
    .filter((a) => a.passId === pass.id)
    .sort((a, b) => (a.decidedAt?.toMillis?.() || 0) - (b.decidedAt?.toMillis?.() || 0));

  const teacherDecision = passApprovals.find((a) => a.stage === 'class_teacher');
  const hodDecision = passApprovals.find((a) => a.stage === 'hod');
  const guardianDecision = passApprovals.find((a) => a.stage === 'guardian');

  const stageOrderReached = (() => {
    switch (pass.status) {
      case 'pending_teacher':
        return 1;
      case 'pending_hod':
        return 2;
      case 'pending_guardian':
        return 3;
      case 'approved_qr_ready':
      case 'exited':
      case 'completed':
      case 'revoked':
      case 'expired':
        return 4;
      case 'rejected':
        if (pass.rejectedByRole === 'class_teacher' || teacherDecision?.decision === 'rejected') return 1;
        if (pass.rejectedByRole === 'hod' || hodDecision?.decision === 'rejected') return 2;
        if (pass.rejectedByRole === 'guardian' || guardianDecision?.decision === 'rejected') return 3;
        if (hodDecision?.decision === 'approved') return 3;
        if (teacherDecision?.decision === 'approved' || pass.hodUid) return 2;
        return 1;
      default:
        return 1;
    }
  })();

  const teacherRejected =
    teacherDecision?.decision === 'rejected' ||
    (pass.status === 'rejected' &&
      (pass.rejectedByRole === 'class_teacher' ||
        (!pass.rejectedByRole && !hodDecision && !guardianDecision && stageOrderReached === 1)));
  const teacherDone =
    teacherDecision?.decision === 'approved' ||
    (!teacherRejected && stageOrderReached >= 2);

  const hodRejected =
    hodDecision?.decision === 'rejected' ||
    (pass.status === 'rejected' &&
      (pass.rejectedByRole === 'hod' ||
        (!pass.rejectedByRole && !guardianDecision && stageOrderReached === 2)));
  const hodDone =
    hodDecision?.decision === 'approved' ||
    (!hodRejected && !teacherRejected && stageOrderReached >= 3);

  const guardianRejected =
    guardianDecision?.decision === 'rejected' ||
    (pass.status === 'rejected' &&
      (pass.rejectedByRole === 'guardian' ||
        (!pass.rejectedByRole && stageOrderReached === 3)));
  const guardianDone =
    guardianDecision?.decision === 'approved' ||
    (!guardianRejected && !hodRejected && !teacherRejected && stageOrderReached >= 4);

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
        : teacherRejected
        ? 'REJECTED by Class Teacher'
        : teacherDone
        ? 'APPROVED by Class Teacher'
        : 'Pending assigned Class Teacher',
      state: teacherRejected
        ? ('rejected' as const)
        : teacherDone
        ? ('done' as const)
        : pass.status === 'pending_teacher'
        ? ('current' as const)
        : ('pending' as const),
      detail: teacherDecision?.remarks
        ? `${teacherDecision.remarks} · ${formatTimestamp(teacherDecision.decidedAt)}`
        : teacherDecision
        ? formatTimestamp(teacherDecision.decidedAt)
        : teacherRejected && pass.rejectionReason
        ? pass.rejectionReason
        : teacherDone
        ? 'Forwarded to HOD'
        : '—',
    },
    {
      title: '03. HOD (Computer Technology) Review',
      subtitle: hodDecision
        ? `${hodDecision.decision.toUpperCase()} by ${hodDecision.actorName}`
        : teacherRejected
        ? 'Skipped (rejected at Class Teacher stage)'
        : hodRejected
        ? 'REJECTED by HOD'
        : hodDone
        ? 'APPROVED by HOD'
        : 'Pending HOD review',
      state: hodRejected
        ? ('rejected' as const)
        : hodDone
        ? ('done' as const)
        : pass.status === 'pending_hod'
        ? ('current' as const)
        : ('pending' as const),
      detail: hodDecision?.remarks
        ? `${hodDecision.remarks} · ${formatTimestamp(hodDecision.decidedAt)}`
        : hodDecision
        ? formatTimestamp(hodDecision.decidedAt)
        : hodRejected && pass.rejectionReason
        ? pass.rejectionReason
        : hodDone
        ? 'Forwarded to Parent / Guardian'
        : '—',
    },
    {
      title: '04. Parent / Guardian Confirmation',
      subtitle: guardianDecision
        ? `${guardianDecision.decision.toUpperCase()} by ${guardianDecision.actorName}`
        : teacherRejected || hodRejected
        ? 'Skipped (rejected at earlier stage)'
        : guardianRejected
        ? `REJECTED by Parent / Guardian (${pass.guardianEmail})`
        : guardianDone
        ? `CONFIRMED by Parent / Guardian (${pass.guardianEmail})`
        : `Linked Guardian: ${pass.guardianEmail}`,
      state: guardianRejected
        ? ('rejected' as const)
        : guardianDone
        ? ('done' as const)
        : pass.status === 'pending_guardian'
        ? ('current' as const)
        : ('pending' as const),
      detail: guardianDecision?.remarks
        ? `${guardianDecision.remarks} · ${formatTimestamp(guardianDecision.decidedAt)}`
        : guardianDecision
        ? formatTimestamp(guardianDecision.decidedAt)
        : guardianRejected && pass.rejectionReason
        ? pass.rejectionReason
        : guardianDone
        ? 'Cryptographic QR Pass Authorized'
        : '—',
    },
    {
      title: '05. Secure QR Issued & Gate Verification',
      subtitle:
        pass.status === 'completed'
          ? 'Exit & Return verified at campus gate'
          : pass.status === 'exited'
          ? 'Student exited campus · Return scan pending'
          : pass.status === 'approved_qr_ready'
          ? 'Opaque QR pass active for Security Guard scan'
          : pass.status === 'revoked'
          ? `Pass revoked${pass.rejectionReason ? `: ${pass.rejectionReason}` : ''}`
          : pass.status === 'expired'
          ? 'QR pass expired before completion'
          : pass.status === 'rejected'
          ? pass.rejectedByRole === 'super_admin'
            ? `Rejected by Super Admin${pass.rejectionReason ? `: ${pass.rejectionReason}` : ''}`
            : 'Closed without QR generation'
          : 'Issued only after all 3 approvals',
      state:
        pass.status === 'completed'
          ? ('done' as const)
          : pass.status === 'revoked' ||
            pass.status === 'expired' ||
            (pass.status === 'rejected' && pass.rejectedByRole === 'super_admin')
          ? ('rejected' as const)
          : pass.status === 'approved_qr_ready' || pass.status === 'exited'
          ? ('current' as const)
          : ('pending' as const),
      detail: `Version #${pass.version} · Updated ${formatTimestamp(pass.updatedAt)}`,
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
