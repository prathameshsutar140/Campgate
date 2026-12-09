/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BrowserRouter } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthPortal } from './components/AuthPortal';
import { DashboardShell } from './components/DashboardShell';

function AppRoot() {
  const { appUser, loading, logout } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 border-2 border-slate-900 dark:border-white border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Loading CampusGate...
          </p>
        </div>
      </div>
    );
  }

  if (!appUser) {
    return <AuthPortal />;
  }

  if (appUser.status !== 'active') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="max-w-md w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            Account {appUser.status === 'suspended' ? 'Suspended' : 'Pending Activation'}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Your CampusGate account ({appUser.email}) currently has status{' '}
            <span className="font-mono font-medium">{appUser.status}</span>. Please contact the
            Department Super Admin to activate your access.
          </p>
          <button
            type="button"
            onClick={() => void logout()}
            className="w-full py-2.5 px-4 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  if (appUser.role === 'guardian') {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
        <div className="max-w-md w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
            Parent / Guardian Workspace Unavailable
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            The Parent / Guardian workspace has been removed from CampusGate. Gate passes are now
            approved sequentially by the Class Teacher and HOD. Please contact your Department Super
            Admin if you need an updated role ({appUser.email}).
          </p>
          <button
            type="button"
            onClick={() => void logout()}
            className="w-full py-2.5 px-4 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  return <DashboardShell />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <AppRoot />
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
