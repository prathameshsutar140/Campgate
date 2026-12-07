import React, { useState } from 'react';
import { Check, Eye, QrCode, ShieldOff, X } from 'lucide-react';
import {
  processSequentialDecision,
  revokeActiveGatePass,
} from '../services/gatePassService';
import type { GatePassApproval, GatePassRequest, UserRole } from '../types/campusgate';
import { PassTimelineModal } from './PassTimelineModal';
import { QrPassModal } from './QrPassModal';
import { formatTimestamp, StatusLabel } from './StatusText';

function formatActionError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  try {
    const parsed = JSON.parse(err.message) as { error?: string; operationType?: string; path?: string };
    if (parsed && typeof parsed.error === 'string') {
      return parsed.path
        ? `${parsed.error} (${parsed.operationType || 'write'} ${parsed.path})`
        : parsed.error;
    }
  } catch {
    // Plain error message
  }
  return err.message || fallback;
}

interface ApprovalQueueTableProps {
  title: string;
  passes: GatePassRequest[];
  approvals: GatePassApproval[];
  actorUid: string;
  actorName: string;
  actorEmail: string;
  actorRole: UserRole;
  decisionStage?: 'class_teacher' | 'hod' | 'guardian';
  qrExpiryMinutes?: number;
  allowRevoke?: boolean;
}

export const ApprovalQueueTable: React.FC<ApprovalQueueTableProps> = ({
  title,
  passes,
  approvals,
  actorUid,
  actorName,
  actorEmail,
  actorRole,
  decisionStage,
  qrExpiryMinutes = 180,
  allowRevoke = false,
}) => {
  const [timelinePass, setTimelinePass] = useState<GatePassRequest | null>(null);
  const [qrPass, setQrPass] = useState<GatePassRequest | null>(null);
  const [rejectTarget, setRejectTarget] = useState<GatePassRequest | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<GatePassRequest | null>(null);
  const [remarks, setRemarks] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const liveTimelinePass = timelinePass
    ? passes.find((p) => p.id === timelinePass.id) || timelinePass
    : null;
  const liveQrPass = qrPass ? passes.find((p) => p.id === qrPass.id) || qrPass : null;

  const handleApprove = async (pass: GatePassRequest) => {
    if (!decisionStage) return;
    setBusyId(pass.id);
    setMessage(null);
    try {
      const res = await processSequentialDecision({
        passId: pass.id,
        expectedVersion: pass.version,
        decision: 'approved',
        actorUid,
        actorName,
        actorEmail,
        actorRole: decisionStage,
        qrExpiryMinutes,
      });
      setMessage({
        type: 'ok',
        text:
          decisionStage === 'guardian' && res.tokenId
            ? `Confirmed ${pass.passNumber}. Cryptographic QR pass generated (${res.tokenId}).`
            : `Approved ${pass.passNumber} and forwarded to next stage.`,
      });
    } catch (err) {
      setMessage({
        type: 'err',
        text: formatActionError(err, 'Approval transaction failed.'),
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectTarget || !decisionStage) return;
    setBusyId(rejectTarget.id);
    setMessage(null);
    try {
      await processSequentialDecision({
        passId: rejectTarget.id,
        expectedVersion: rejectTarget.version,
        decision: 'rejected',
        remarks,
        actorUid,
        actorName,
        actorEmail,
        actorRole: decisionStage,
      });
      setMessage({
        type: 'ok',
        text: `Rejected ${rejectTarget.passNumber}. Workflow stopped.`,
      });
      setRejectTarget(null);
      setRemarks('');
    } catch (err) {
      setMessage({
        type: 'err',
        text: formatActionError(err, 'Rejection failed.'),
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRevoke = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revokeTarget) return;
    setBusyId(revokeTarget.id);
    setMessage(null);
    try {
      await revokeActiveGatePass({
        passId: revokeTarget.id,
        expectedVersion: revokeTarget.version,
        tokenId: revokeTarget.qrTokenId,
        actorUid,
        actorRole,
        actorEmail,
        reason: remarks || 'Revoked by college authority',
      });
      setMessage({
        type: 'ok',
        text: `Revoked active QR pass ${revokeTarget.passNumber}.`,
      });
      setRevokeTarget(null);
      setRemarks('');
    } catch (err) {
      setMessage({
        type: 'err',
        text: formatActionError(err, 'Revocation failed.'),
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      {message && (
        <div
          className={`rounded-xl border p-3.5 text-sm ${
            message.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900 dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-200'
              : 'bg-red-50 border-red-200 text-red-900 dark:bg-red-950/30 dark:border-red-800 dark:text-red-200'
          }`}
        >
          {message.text}
        </div>
      )}

      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            {title} ({passes.length})
          </h3>
          <span className="text-xs text-slate-500">Sequential Transaction Policy</span>
        </div>

        {passes.length === 0 ? (
          <p className="p-6 text-sm text-slate-500">No requests in this queue.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                  <th className="py-3 px-4 font-medium">Pass / Student</th>
                  <th className="py-3 px-4 font-medium">Class</th>
                  <th className="py-3 px-4 font-medium">Reason</th>
                  <th className="py-3 px-4 font-medium">Window</th>
                  <th className="py-3 px-4 font-medium">Status</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {passes.map((pass) => {
                  const canActOnStage =
                    (decisionStage === 'class_teacher' && pass.status === 'pending_teacher') ||
                    (decisionStage === 'hod' && pass.status === 'pending_hod') ||
                    (decisionStage === 'guardian' && pass.status === 'pending_guardian');
                  const isBusy = busyId === pass.id;

                  return (
                    <tr key={pass.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-white">
                          {pass.studentName}
                        </div>
                        <div className="text-xs font-mono text-slate-500">
                          {pass.rollNumber} · {pass.passNumber}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        Sem {pass.semesterNumber} Div {pass.divisionName}
                      </td>
                      <td className="py-3 px-4 max-w-xs">
                        <div className="font-medium text-xs text-slate-800 dark:text-slate-200">
                          {pass.reasonCategory}
                        </div>
                        <div className="text-xs text-slate-500 truncate">{pass.reasonDetails}</div>
                      </td>
                      <td className="py-3 px-4 text-xs font-mono tabular-nums whitespace-nowrap text-slate-600 dark:text-slate-300">
                        <div>Out: {formatTimestamp(pass.requestedExitAt)}</div>
                        <div>In: {formatTimestamp(pass.expectedReturnAt)}</div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <StatusLabel status={pass.status} />
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => setTimelinePass(pass)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[36px]"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Timeline
                        </button>

                        {(pass.status === 'approved_qr_ready' || pass.status === 'exited') &&
                          actorRole === 'student' && (
                          <button
                            type="button"
                            onClick={() => setQrPass(pass)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-500 min-h-[36px]"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                            QR Pass
                          </button>
                        )}

                        {canActOnStage && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleApprove(pass)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-500 disabled:opacity-50 min-h-[36px]"
                            >
                              <Check className="w-3.5 h-3.5" />
                              {decisionStage === 'guardian' ? 'Confirm' : 'Approve'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setRejectTarget(pass);
                                setRemarks('');
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-800 text-red-700 dark:text-red-400 text-xs font-medium hover:bg-red-50 dark:hover:bg-red-950/30 min-h-[36px]"
                            >
                              <X className="w-3.5 h-3.5" />
                              Reject
                            </button>
                          </>
                        )}

                        {allowRevoke && pass.status === 'approved_qr_ready' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setRevokeTarget(pass);
                              setRemarks('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 text-amber-800 dark:text-amber-300 text-xs font-medium hover:bg-amber-50 dark:hover:bg-amber-950/30 min-h-[36px]"
                          >
                            <ShieldOff className="w-3.5 h-3.5" />
                            Revoke
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {liveTimelinePass && (
        <PassTimelineModal
          pass={liveTimelinePass}
          approvals={approvals}
          onClose={() => setTimelinePass(null)}
        />
      )}

      {liveQrPass && (
        <QrPassModal
          pass={liveQrPass}
          studentUid={actorUid}
          studentEmail={actorEmail}
          canRotate={actorRole === 'student' && liveQrPass.status === 'approved_qr_ready'}
          onClose={() => setQrPass(null)}
        />
      )}

      {rejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleReject}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4"
          >
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Reject Gate Pass {rejectTarget.passNumber}
            </h3>
            <p className="text-xs text-slate-500">
              Workflow stops immediately upon rejection and no QR code will be generated.
            </p>
            <textarea
              required
              minLength={3}
              maxLength={400}
              rows={3}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Enter mandatory rejection reason..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === rejectTarget.id}
                className="px-4 py-2 rounded-lg bg-red-600 text-white text-xs font-medium hover:bg-red-500"
              >
                Confirm Rejection
              </button>
            </div>
          </form>
        </div>
      )}

      {revokeTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleRevoke}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4"
          >
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Revoke Active QR Pass {revokeTarget.passNumber}
            </h3>
            <textarea
              required
              minLength={3}
              maxLength={300}
              rows={3}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Reason for revoking active QR pass..."
              className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3 text-sm"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRevokeTarget(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === revokeTarget.id}
                className="px-4 py-2 rounded-lg bg-amber-600 text-white text-xs font-medium hover:bg-amber-500"
              >
                Revoke QR Pass
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
