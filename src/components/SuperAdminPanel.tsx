import React, { useEffect, useState } from 'react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { Database, KeyRound, Settings, ShieldCheck, UserPlus } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { issueStaffOrRoleInvitation } from '../services/academicService';
import { recordAuditLog } from '../services/auditService';
import { seedFictionalCollegeDataset } from '../services/seedService';
import {
  BRANCH_CODE,
  DEPARTMENT_NAME,
  INSTITUTION_NAME,
  systemSettingsSchema,
} from '../lib/validation';
import {
  ACTIVE_ROLES,
  ROLE_LABELS,
  type ActiveUserRole,
  type AppUser,
  type AuditLog,
  type Invitation,
  type SystemSettings,
  type UserRole,
} from '../types/campusgate';
import { formatTimestamp } from './StatusText';

interface SuperAdminPanelProps {
  actorUid: string;
  actorEmail: string;
  users: AppUser[];
  invitations: Invitation[];
  auditLogs: AuditLog[];
  settings: SystemSettings | null;
}

export const SuperAdminPanel: React.FC<SuperAdminPanelProps> = ({
  actorUid,
  actorEmail,
  users,
  invitations,
  auditLogs,
  settings,
}) => {
  const [subTab, setSubTab] = useState<'users' | 'settings' | 'audit'>('users');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [invitePhone, setInvitePhone] = useState('');
  const [inviteRole, setInviteRole] = useState<Exclude<ActiveUserRole, 'super_admin'>>('class_teacher');
  const [seeding, setSeeding] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [qrExpiryMinutes, setQrExpiryMinutes] = useState(settings?.qrExpiryMinutes ?? 180);
  const [maxDailyPasses, setMaxDailyPasses] = useState(settings?.maxDailyPassesPerStudent ?? 2);
  const [sameDayOnly, setSameDayOnly] = useState(settings?.allowSameDayReturnOnly ?? true);
  const [graceMinutes, setGraceMinutes] = useState(settings?.lateReturnGraceMinutes ?? 15);
  const [appCheckEnforced, setAppCheckEnforced] = useState(settings?.appCheckEnforced ?? false);

  useEffect(() => {
    if (!settings) return;
    setQrExpiryMinutes(settings.qrExpiryMinutes);
    setMaxDailyPasses(settings.maxDailyPassesPerStudent);
    setSameDayOnly(settings.allowSameDayReturnOnly);
    setGraceMinutes(settings.lateReturnGraceMinutes);
    setAppCheckEnforced(settings.appCheckEnforced);
  }, [settings]);

  const reportAdminError = (err: unknown, op: OperationType, path: string, fallback: string) => {
    try {
      handleFirestoreError(err, op, path);
    } catch (formatted) {
      let text = fallback;
      if (formatted instanceof Error) {
        try {
          const parsed = JSON.parse(formatted.message) as { error?: string };
          text = parsed.error || formatted.message;
        } catch {
          text = formatted.message;
        }
      }
      setFeedback({ type: 'err', text });
    }
  };

  const handleIssueInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const id = await issueStaffOrRoleInvitation({
        email: inviteEmail,
        fullName: inviteName,
        phone: invitePhone,
        role: inviteRole,
        actorUid,
        actorEmail,
      });
      setFeedback({
        type: 'ok',
        text: `Issued ${ROLE_LABELS[inviteRole]} invitation (${id}) for ${inviteEmail.toLowerCase()}. When they sign in with Google/email using that address, they can activate their account.`,
      });
      setInviteEmail('');
      setInviteName('');
      setInvitePhone('');
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to issue invitation.',
      });
    }
  };

  const handleUpdateUserRole = async (targetUser: AppUser, nextRole: UserRole) => {
    setFeedback(null);
    try {
      await updateDoc(doc(db, 'users', targetUser.uid), {
        role: nextRole,
        updatedAt: serverTimestamp(),
      });
      await recordAuditLog({
        actorUid,
        actorRole: 'super_admin',
        actorEmail,
        action: 'UPDATE_USER_ROLE',
        targetCollection: 'users',
        targetId: targetUser.uid,
        details: `Changed ${targetUser.email} role from ${targetUser.role} to ${nextRole}`,
        severity: 'security',
      });
      setFeedback({ type: 'ok', text: `Updated ${targetUser.fullName} to ${ROLE_LABELS[nextRole]}.` });
    } catch (err) {
      reportAdminError(err, OperationType.UPDATE, `users/${targetUser.uid}`, 'Failed to update role.');
    }
  };

  const handleToggleUserStatus = async (targetUser: AppUser) => {
    setFeedback(null);
    const nextStatus = targetUser.status === 'active' ? 'suspended' : 'active';
    try {
      await updateDoc(doc(db, 'users', targetUser.uid), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      await recordAuditLog({
        actorUid,
        actorRole: 'super_admin',
        actorEmail,
        action: 'TOGGLE_USER_STATUS',
        targetCollection: 'users',
        targetId: targetUser.uid,
        details: `Set ${targetUser.email} status to ${nextStatus}`,
        severity: 'security',
      });
      setFeedback({ type: 'ok', text: `Set ${targetUser.fullName} status to ${nextStatus}.` });
    } catch (err) {
      reportAdminError(
        err,
        OperationType.UPDATE,
        `users/${targetUser.uid}`,
        'Failed to toggle user status.'
      );
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const parsed = systemSettingsSchema.safeParse({
      qrExpiryMinutes,
      maxDailyPassesPerStudent: maxDailyPasses,
      allowSameDayReturnOnly: sameDayOnly,
      lateReturnGraceMinutes: graceMinutes,
      appCheckEnforced,
    });
    if (!parsed.success) {
      setFeedback({ type: 'err', text: parsed.error.issues[0]?.message || 'Invalid settings.' });
      return;
    }

    try {
      await setDoc(doc(db, 'systemSettings', 'default'), {
        id: 'default',
        institutionName: INSTITUTION_NAME,
        departmentName: DEPARTMENT_NAME,
        departmentCode: BRANCH_CODE,
        qrExpiryMinutes: parsed.data.qrExpiryMinutes,
        maxDailyPassesPerStudent: parsed.data.maxDailyPassesPerStudent,
        allowSameDayReturnOnly: parsed.data.allowSameDayReturnOnly,
        lateReturnGraceMinutes: parsed.data.lateReturnGraceMinutes,
        appCheckEnforced: parsed.data.appCheckEnforced,
        smsProviderConfigured: false,
        emailProviderConfigured: false,
        updatedByUid: actorUid,
        updatedAt: serverTimestamp(),
      });
      await recordAuditLog({
        actorUid,
        actorRole: 'super_admin',
        actorEmail,
        action: 'UPDATE_SYSTEM_SETTINGS',
        targetCollection: 'systemSettings',
        targetId: 'default',
        details: `QR expiry=${parsed.data.qrExpiryMinutes}m, maxDaily=${parsed.data.maxDailyPassesPerStudent}`,
        severity: 'security',
      });
      setFeedback({ type: 'ok', text: 'System configuration saved to Firestore.' });
    } catch (err) {
      reportAdminError(
        err,
        OperationType.WRITE,
        'systemSettings/default',
        'Failed to save settings.'
      );
    }
  };

  const handleSeedDataset = async () => {
    setSeeding(true);
    setFeedback(null);
    try {
      await seedFictionalCollegeDataset(actorUid, actorEmail);
      setFeedback({
        type: 'ok',
        text: 'Seeded SES Polytechnic College, Solapur (CO Semesters 1–6, Divisions A & B), fictional students, guardians, attendance, and sample passes.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Seeding failed.',
      });
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('users')}
            className={`px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'users'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Users &amp; Role Invites ({users.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('settings')}
            className={`px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'settings'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            System Configuration
          </button>
          <button
            type="button"
            onClick={() => setSubTab('audit')}
            className={`px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'audit'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Audit Logs ({auditLogs.length})
          </button>
        </div>

        <button
          type="button"
          disabled={seeding}
          onClick={() => void handleSeedDataset()}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
        >
          <Database className="w-4 h-4 text-emerald-600" />
          {seeding ? 'Seeding Dataset...' : 'Seed SES Polytechnic Sample Data'}
        </button>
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

      {subTab === 'users' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleIssueInvite}
            className="lg:col-span-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-slate-700 dark:text-slate-300" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Invite Staff / Guard / User
              </h3>
            </div>
            <p className="text-xs text-slate-500">
              Issue a verified role invitation for HOD, Class Teacher, Security Guard, or Student. (No Principal or Guardian workspace roles exist.)
            </p>
            <div>
              <label className="block text-xs font-medium mb-1">Full Name</label>
              <input
                required
                minLength={2}
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                placeholder="Prof. R. S. Kulkarni"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Google / Verified Email</label>
              <input
                required
                type="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                placeholder="faculty@sespoly.edu.in"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Phone</label>
              <input
                value={invitePhone}
                onChange={(e) => setInvitePhone(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                placeholder="+91-9823000000"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Assigned Role</label>
              <select
                value={inviteRole}
                onChange={(e) =>
                  setInviteRole(e.target.value as Exclude<ActiveUserRole, 'super_admin'>)
                }
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="hod">HOD (Computer Technology)</option>
                <option value="class_teacher">Class Teacher</option>
                <option value="security_guard">Security Guard</option>
                <option value="student">Student</option>
              </select>
            </div>
            <button
              type="submit"
              className="w-full py-2.5 px-4 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium hover:bg-slate-800"
            >
              Issue Secure Invitation
            </button>
          </form>

          <div className="lg:col-span-8 space-y-6">
            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Active Registered Users
                </h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                      <th className="py-3 px-4">User</th>
                      <th className="py-3 px-4">Role</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {users.map((u) => (
                      <tr key={u.uid}>
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900 dark:text-white">
                            {u.fullName}
                          </div>
                          <div className="text-xs text-slate-500">{u.email}</div>
                        </td>
                        <td className="py-2.5 px-4">
                          <select
                            value={u.role}
                            disabled={u.uid === actorUid}
                            onChange={(e) =>
                              void handleUpdateUserRole(u, e.target.value as UserRole)
                            }
                            className="rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                          >
                            {(u.role === 'guardian'
                              ? [...ACTIVE_ROLES, 'guardian' as UserRole]
                              : ACTIVE_ROLES
                            ).map((r) => (
                              <option key={r} value={r}>
                                {ROLE_LABELS[r]}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2.5 px-4 text-xs font-medium">
                          {u.status === 'active' ? (
                            <span className="text-emerald-700 dark:text-emerald-400">Active</span>
                          ) : (
                            <span className="text-red-600 dark:text-red-400">{u.status}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          {u.uid !== actorUid && (
                            <button
                              type="button"
                              onClick={() => void handleToggleUserStatus(u)}
                              className="text-xs font-medium text-slate-700 dark:text-slate-300 underline hover:text-slate-900"
                            >
                              {u.status === 'active' ? 'Suspend' : 'Activate'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                  Issued Invitations ({invitations.length})
                </h3>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto">
                {invitations.map((inv) => (
                  <div key={inv.id} className="px-5 py-3 flex items-center justify-between gap-3 text-sm">
                    <div>
                      <p className="font-medium text-slate-900 dark:text-white">
                        {inv.fullName} · <span className="text-xs text-slate-500">{inv.email}</span>
                      </p>
                      <p className="text-xs text-slate-500">
                        Role: {ROLE_LABELS[inv.role]} · ID: <span className="font-mono">{inv.id}</span>
                      </p>
                    </div>
                    <span className="text-xs font-mono font-medium uppercase text-slate-600 dark:text-slate-300">
                      {inv.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {subTab === 'settings' && (
        <form
          onSubmit={handleSaveSettings}
          className="max-w-2xl rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5"
        >
          <div className="flex items-center gap-2">
            <Settings className="w-5 h-5 text-slate-700 dark:text-slate-300" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Institution &amp; QR Security Configuration
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                QR Token Expiry (Minutes)
              </label>
              <input
                type="number"
                min={15}
                max={720}
                value={qrExpiryMinutes}
                onChange={(e) => setQrExpiryMinutes(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Max Daily Passes per Student
              </label>
              <input
                type="number"
                min={1}
                max={10}
                value={maxDailyPasses}
                onChange={(e) => setMaxDailyPasses(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                Late Return Grace (Minutes)
              </label>
              <input
                type="number"
                min={0}
                max={180}
                value={graceMinutes}
                onChange={(e) => setGraceMinutes(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 tabular-nums"
              />
            </div>

            <div className="flex flex-col justify-end gap-2">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={sameDayOnly}
                  onChange={(e) => setSameDayOnly(e.target.checked)}
                />
                Enforce Same-Day Return Only
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={appCheckEnforced}
                  onChange={(e) => setAppCheckEnforced(e.target.checked)}
                />
                Firebase App Check Enforced
              </label>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
            <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-200">
              <KeyRound className="w-4 h-4" />
              External Provider Status
            </div>
            <p>
              SMS &amp; Email gateways remain disabled until server-side Cloud Function provider credentials (e.g., Twilio/MSG91/Resend) are configured in Firebase Secrets.
            </p>
          </div>

          <button
            type="submit"
            className="px-5 py-2.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium hover:bg-slate-800"
          >
            Save Settings
          </button>
        </form>
      )}

      {subTab === 'audit' && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-slate-700 dark:text-slate-300" />
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Immutable Security &amp; Workflow Audit Logs
            </h3>
          </div>
          <div className="overflow-x-auto max-h-[540px]">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                  <th className="py-3 px-4">Time</th>
                  <th className="py-3 px-4">Actor</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Target</th>
                  <th className="py-3 px-4">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {[...auditLogs]
                  .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0))
                  .map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-4 text-xs font-mono tabular-nums whitespace-nowrap text-slate-500">
                        {formatTimestamp(log.createdAt)}
                      </td>
                      <td className="py-2.5 px-4 text-xs">
                        <div className="font-medium text-slate-900 dark:text-white">
                          {log.actorEmail || log.actorUid}
                        </div>
                        <div className="text-slate-500 font-mono">{log.actorRole}</div>
                      </td>
                      <td className="py-2.5 px-4 text-xs font-mono font-medium">
                        <span
                          className={
                            log.severity === 'security'
                              ? 'text-red-700 dark:text-red-400'
                              : log.severity === 'warning'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-slate-700 dark:text-slate-300'
                          }
                        >
                          {log.action}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-xs font-mono text-slate-500">
                        {log.targetCollection}/{log.targetId}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 dark:text-slate-300">
                        {log.details || '—'}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
