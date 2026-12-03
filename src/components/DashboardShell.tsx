import React, { useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  ClipboardCheck,
  GraduationCap,
  LogOut,
  Moon,
  QrCode,
  Settings,
  Shield,
  Sun,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useCampusData } from '../hooks/useCampusData';
import { ROLE_LABELS, type UserRole } from '../types/campusgate';
import { ApprovalQueueTable } from './ApprovalQueueTable';
import { GuardScannerPanel } from './GuardScannerPanel';
import { NotificationsPanel } from './NotificationsPanel';
import { OfflineIndicator, PWAInstallButton } from './PWAControls';
import { ReportsAnalyticsPanel } from './ReportsAnalyticsPanel';
import { StudentGuardianManager } from './StudentGuardianManager';
import { StudentPortalPanel } from './StudentPortalPanel';
import { SuperAdminPanel } from './SuperAdminPanel';

interface NavItem {
  to: string;
  label: string;
  Icon: React.FC<{ className?: string }>;
}

function getNavForRole(role: UserRole): NavItem[] {
  switch (role) {
    case 'super_admin':
      return [
        { to: '/admin', label: 'Admin & Config', Icon: Settings },
        { to: '/queues', label: 'All Passes', Icon: ClipboardCheck },
        { to: '/academic', label: 'Students & Staff', Icon: Users },
        { to: '/reports', label: 'Reports', Icon: BarChart3 },
        { to: '/notifications', label: 'Alerts', Icon: Bell },
      ];
    case 'hod':
      return [
        { to: '/hod', label: 'HOD Queue', Icon: ClipboardCheck },
        { to: '/academic', label: 'Department', Icon: GraduationCap },
        { to: '/reports', label: 'Reports', Icon: BarChart3 },
        { to: '/notifications', label: 'Alerts', Icon: Bell },
      ];
    case 'class_teacher':
      return [
        { to: '/teacher', label: 'Approvals', Icon: ClipboardCheck },
        { to: '/academic', label: 'My Class', Icon: Users },
        { to: '/reports', label: 'Reports', Icon: BarChart3 },
        { to: '/notifications', label: 'Alerts', Icon: Bell },
      ];
    case 'student':
      return [
        { to: '/student', label: 'Gate Pass', Icon: QrCode },
        { to: '/notifications', label: 'Alerts', Icon: Bell },
      ];
    case 'guardian':
      return [
        { to: '/guardian', label: 'Confirmations', Icon: Shield },
        { to: '/notifications', label: 'Alerts', Icon: Bell },
      ];
    case 'security_guard':
      return [
        { to: '/guard', label: 'QR Scanner', Icon: QrCode },
        { to: '/notifications', label: 'Alerts', Icon: Bell },
      ];
  }
}

function getDefaultRoute(role: UserRole): string {
  switch (role) {
    case 'super_admin':
      return '/admin';
    case 'hod':
      return '/hod';
    case 'class_teacher':
      return '/teacher';
    case 'student':
      return '/student';
    case 'guardian':
      return '/guardian';
    case 'security_guard':
      return '/guard';
  }
}

export const DashboardShell: React.FC = () => {
  const { appUser, logout } = useAuth();
  const data = useCampusData(appUser);
  const [darkMode, setDarkMode] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  if (!appUser) return null;

  const navItems = getNavForRole(appUser.role);
  const defaultRoute = getDefaultRoute(appUser.role);
  const unreadAlerts = data.notifications.filter((n) => !n.read).length;

  // Derived role-scoped subsets
  const studentRecord = data.students.find(
    (s) => s.uid === appUser.uid || s.email.toLowerCase() === appUser.email.toLowerCase()
  );
  const guardianLink = data.studentGuardians.find(
    (l) => l.studentUid === appUser.uid || l.studentId === studentRecord?.id
  );

  const teacherAssignmentsForUser = data.teacherAssignments.filter(
    (ta) => ta.active && ta.teacherUid === appUser.uid
  );

  const teacherQueue = data.gatePasses.filter((p) => {
    if (p.status !== 'pending_teacher') return false;
    const classAssignment = data.teacherAssignments.find(
      (ta) =>
        ta.active &&
        ta.semesterNumber === p.semesterNumber &&
        ta.divisionName === p.divisionName &&
        ta.academicYearId === p.academicYearId
    );
    if (classAssignment) {
      return classAssignment.teacherUid === appUser.uid;
    }
    if (teacherAssignmentsForUser.length > 0) {
      return (
        teacherAssignmentsForUser.some(
          (ta) =>
            ta.semesterNumber === p.semesterNumber &&
            ta.divisionName === p.divisionName &&
            ta.academicYearId === p.academicYearId
        ) && (!p.assignedTeacherUid || p.assignedTeacherUid === appUser.uid)
      );
    }
    return !p.assignedTeacherUid || p.assignedTeacherUid === appUser.uid;
  });

  const hodQueue = data.gatePasses.filter((p) => p.status === 'pending_hod');
  const guardianPendingQueue = data.gatePasses.filter((p) => p.status === 'pending_guardian');

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md px-4 lg:px-6 py-3">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-6">
          <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
            CampusGate
          </span>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `whitespace-nowrap shrink-0 transition-colors pb-0.5 ${
                    isActive
                      ? 'text-slate-900 dark:text-white border-b-2 border-slate-900 dark:border-white'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`
                }
              >
                {item.label}
                {item.to === '/notifications' && unreadAlerts > 0 ? ` (${unreadAlerts})` : ''}
              </NavLink>
            ))}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={() => setDarkMode((v) => !v)}
              aria-label="Toggle dark theme"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:bg-slate-800 whitespace-nowrap shrink-0 min-h-[40px]"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Viewport */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 lg:px-6 py-6 pb-24 md:pb-8 space-y-6">
        {/* Clean Contextual Identity Strip */}
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
              {ROLE_LABELS[appUser.role]} Workspace
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              SES Polytechnic College, Solapur · Department of Computer Technology · {appUser.fullName} ({appUser.email})
            </p>
          </div>
          {data.systemSettings && (
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              QR Expiry: {data.systemSettings.qrExpiryMinutes}m · Daily Limit:{' '}
              {data.systemSettings.maxDailyPassesPerStudent}
            </div>
          )}
        </div>

        <Routes>
          {appUser.role === 'super_admin' && (
            <>
              <Route
                path="/admin"
                element={
                  <SuperAdminPanel
                    actorUid={appUser.uid}
                    actorEmail={appUser.email}
                    users={data.users}
                    invitations={data.invitations}
                    auditLogs={data.auditLogs}
                    settings={data.systemSettings}
                  />
                }
              />
              <Route
                path="/queues"
                element={
                  <ApprovalQueueTable
                    title="All Computer Technology Gate Passes"
                    passes={data.gatePasses}
                    approvals={data.approvals}
                    actorUid={appUser.uid}
                    actorName={appUser.fullName}
                    actorEmail={appUser.email}
                    actorRole={appUser.role}
                    allowRevoke
                  />
                }
              />
            </>
          )}

          {appUser.role === 'hod' && (
            <Route
              path="/hod"
              element={
                <div className="space-y-6">
                  <ApprovalQueueTable
                    title="HOD Pending Approval Queue"
                    passes={hodQueue}
                    approvals={data.approvals}
                    actorUid={appUser.uid}
                    actorName={appUser.fullName}
                    actorEmail={appUser.email}
                    actorRole="hod"
                    decisionStage="hod"
                    qrExpiryMinutes={data.systemSettings?.qrExpiryMinutes}
                  />
                  <ApprovalQueueTable
                    title="All Department Gate Passes"
                    passes={data.gatePasses}
                    approvals={data.approvals}
                    actorUid={appUser.uid}
                    actorName={appUser.fullName}
                    actorEmail={appUser.email}
                    actorRole="hod"
                    allowRevoke
                  />
                </div>
              }
            />
          )}

          {appUser.role === 'class_teacher' && (
            <Route
              path="/teacher"
              element={
                <div className="space-y-6">
                  <ApprovalQueueTable
                    title="Pending Class Teacher Approvals"
                    passes={teacherQueue}
                    approvals={data.approvals}
                    actorUid={appUser.uid}
                    actorName={appUser.fullName}
                    actorEmail={appUser.email}
                    actorRole="class_teacher"
                    decisionStage="class_teacher"
                  />
                  <ApprovalQueueTable
                    title="Class Gate Pass History"
                    passes={data.gatePasses}
                    approvals={data.approvals}
                    actorUid={appUser.uid}
                    actorName={appUser.fullName}
                    actorEmail={appUser.email}
                    actorRole="class_teacher"
                    allowRevoke
                  />
                </div>
              }
            />
          )}

          {(appUser.role === 'super_admin' ||
            appUser.role === 'hod' ||
            appUser.role === 'class_teacher') && (
            <>
              <Route
                path="/academic"
                element={
                  <StudentGuardianManager
                    actorUid={appUser.uid}
                    actorRole={appUser.role}
                    actorEmail={appUser.email}
                    academicYears={data.academicYears}
                    students={data.students}
                    users={data.users}
                    teacherAssignments={data.teacherAssignments}
                    attendance={data.attendance}
                  />
                }
              />
              <Route
                path="/reports"
                element={
                  <ReportsAnalyticsPanel
                    role={appUser.role}
                    gatePasses={data.gatePasses}
                    movements={data.movements}
                  />
                }
              />
            </>
          )}

          {appUser.role === 'student' && (
            <Route
              path="/student"
              element={
                <StudentPortalPanel
                  studentUid={appUser.uid}
                  studentEmail={appUser.email}
                  studentName={appUser.fullName}
                  studentRecord={studentRecord}
                  guardianLink={guardianLink}
                  teacherAssignments={data.teacherAssignments}
                  gatePasses={data.gatePasses}
                  approvals={data.approvals}
                  attendance={data.attendance}
                  settings={data.systemSettings}
                />
              }
            />
          )}

          {appUser.role === 'guardian' && (
            <Route
              path="/guardian"
              element={
                <div className="space-y-6">
                  <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-2">
                    <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                      Linked Student Wards ({data.studentGuardians.length})
                    </h2>
                    {data.studentGuardians.length === 0 ? (
                      <p className="text-sm text-slate-500">
                        No students linked to {appUser.email} yet.
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-4 text-xs text-slate-600 dark:text-slate-300">
                        {data.studentGuardians.map((link) => (
                          <span key={link.id} className="font-mono">
                            Student ID: {link.studentId} ({link.relation})
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <ApprovalQueueTable
                    title="Pending Parent / Guardian Confirmations"
                    passes={guardianPendingQueue}
                    approvals={data.approvals}
                    actorUid={appUser.uid}
                    actorName={appUser.fullName}
                    actorEmail={appUser.email}
                    actorRole="guardian"
                    decisionStage="guardian"
                    qrExpiryMinutes={data.systemSettings?.qrExpiryMinutes}
                  />

                  <ApprovalQueueTable
                    title="Ward Gate Pass History"
                    passes={data.gatePasses}
                    approvals={data.approvals}
                    actorUid={appUser.uid}
                    actorName={appUser.fullName}
                    actorEmail={appUser.email}
                    actorRole="guardian"
                  />
                </div>
              }
            />
          )}

          {appUser.role === 'security_guard' && (
            <Route
              path="/guard"
              element={
                <GuardScannerPanel
                  guardUid={appUser.uid}
                  guardName={appUser.fullName}
                  guardEmail={appUser.email}
                  gatePasses={data.gatePasses}
                  movements={data.movements}
                  lateReturnGraceMinutes={data.systemSettings?.lateReturnGraceMinutes}
                />
              }
            />
          )}

          <Route
            path="/notifications"
            element={
              <NotificationsPanel uid={appUser.uid} notifications={data.notifications} />
            }
          />

          <Route path="*" element={<Navigate to={defaultRoute} replace />} />
        </Routes>
      </main>

      {/* Mobile Bottom Tab Bar (Thumb-Zone Ergonomics) */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800">
        <div
          className="grid items-center h-16"
          style={{ gridTemplateColumns: `repeat(${navItems.length}, minmax(0, 1fr))` }}
        >
          {navItems.map((item) => {
            const Icon = item.Icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex flex-col items-center justify-center min-h-[44px] text-[11px] font-medium ${
                    isActive
                      ? 'text-slate-900 dark:text-white'
                      : 'text-slate-500 dark:text-slate-400'
                  }`
                }
              >
                <Icon className="w-5 h-5" />
                <span className="mt-0.5 truncate max-w-[72px]">{item.label}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>

      <OfflineIndicator />
    </div>
  );
};
