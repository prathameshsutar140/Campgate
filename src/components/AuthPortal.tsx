import React, { useState } from 'react';
import { KeyRound, LogIn, ShieldCheck, UserCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ROLE_LABELS } from '../types/campusgate';
import { PWAInstallButton } from './PWAControls';

export const AuthPortal: React.FC = () => {
  const {
    firebaseUser,
    pendingInvitation,
    authError,
    signInWithGoogle,
    signInWithEmail,
    createAccountForInvite,
    sendResetEmail,
    activatePendingInvitation,
    logout,
    clearAuthError,
  } = useAuth();

  const [mode, setMode] = useState<'signin' | 'activate' | 'reset'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setInfoMsg(null);
    clearAuthError();
    try {
      if (mode === 'signin') {
        await signInWithEmail(email, password);
      } else if (mode === 'activate') {
        await createAccountForInvite(email, password);
        setInfoMsg(
          'Account created and verification email sent. Verify your email and sign in to claim your CampusGate invitation.'
        );
      } else {
        await sendResetEmail(email);
        setInfoMsg('Password reset email sent if an account exists for that address.');
      }
    } catch {
      // handled in context
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col">
      <header className="w-full border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-6 py-3.5">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-8">
          <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0">
            CampusGate
          </span>
          <div className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            <span className="whitespace-nowrap shrink-0">SES Polytechnic Solapur</span>
            <span className="whitespace-nowrap shrink-0">Computer Technology</span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <PWAInstallButton />
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Institutional Hero Split */}
        <section className="lg:col-span-7 rounded-2xl overflow-hidden relative min-h-[320px] lg:min-h-[540px] border border-slate-200 dark:border-slate-800 bg-slate-900">
          <img
            src="/src/assets/images/campus_gate_hero_1796224508558.jpg"
            alt="SES Polytechnic College Solapur Campus Entrance"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-slate-950/15" />
          <div className="relative h-full p-8 flex flex-col justify-end text-white space-y-4">
            <p className="text-xs font-mono tracking-wide text-emerald-300">
              SES Polytechnic College, Solapur · Maharashtra, India
            </p>
            <h1 className="text-3xl sm:text-4xl font-bold leading-tight text-balance max-w-xl">
              Verified Digital Gate Passes for Computer Technology
            </h1>
            <p className="text-sm text-slate-200 max-w-lg leading-relaxed">
              Sequential multi-stage approval from Class Teacher, HOD, and registered Parent/Guardian before cryptographic QR pass issuance and live Security Guard verification.
            </p>
            <div className="pt-2 flex flex-wrap gap-x-6 gap-y-2 text-xs text-slate-300 font-mono tabular-nums">
              <span>Semesters 1–6</span>
              <span>·</span>
              <span>Divisions A &amp; B</span>
              <span>·</span>
              <span>6 Verified Roles</span>
            </div>
          </div>
        </section>

        {/* Auth & Activation Card */}
        <section className="lg:col-span-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 sm:p-8 flex flex-col justify-center space-y-6">
          {firebaseUser && pendingInvitation ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                <UserCheck className="w-5 h-5" />
                <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
                  Activate Your Invited Account
                </h2>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                A verified CampusGate invitation was found for{' '}
                <span className="font-medium text-slate-900 dark:text-white">
                  {pendingInvitation.email}
                </span>
                .
              </p>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 text-sm space-y-1">
                <p>
                  <span className="text-slate-500">Name:</span>{' '}
                  <span className="font-medium">{pendingInvitation.fullName}</span>
                </p>
                <p>
                  <span className="text-slate-500">Assigned Role:</span>{' '}
                  <span className="font-medium">{ROLE_LABELS[pendingInvitation.role]}</span>
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await activatePendingInvitation(pendingInvitation);
                  } finally {
                    setBusy(false);
                  }
                }}
                className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium min-h-[44px]"
              >
                {busy ? 'Activating Account...' : 'Accept & Activate CampusGate Access'}
              </button>
              <button
                type="button"
                onClick={() => void logout()}
                className="w-full py-2 text-xs text-slate-500 hover:text-slate-800"
              >
                Sign out and switch account
              </button>
            </div>
          ) : firebaseUser ? (
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400">
                <ShieldCheck className="w-5 h-5" />
                <h2 className="text-xl font-semibold text-slate-900 dark:text-white">
                  Invitation Required
                </h2>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Signed in as <span className="font-medium">{firebaseUser.email}</span>.
                {!firebaseUser.emailVerified
                  ? ' Please verify your email address first.'
                  : ' Unrestricted self-registration is disabled. Ask your Class Teacher or Super Admin to issue an invitation for this exact email address.'}
              </p>
              <button
                type="button"
                onClick={() => void logout()}
                className="w-full py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Sign Out
              </button>
            </div>
          ) : (
            <>
              <div>
                <h2 className="text-2xl font-bold text-slate-900 dark:text-white">
                  Sign in to CampusGate
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                  Authorized students, parents, faculty, and gate security only.
                </p>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  clearAuthError();
                  try {
                    await signInWithGoogle();
                  } finally {
                    setBusy(false);
                  }
                }}
                className="w-full inline-flex items-center justify-center gap-2.5 py-3 px-4 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-medium hover:bg-slate-800 dark:hover:bg-slate-200 transition-colors min-h-[44px]"
              >
                <LogIn className="w-4 h-4" />
                Continue with Google
              </button>

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                <span className="mx-3 text-xs text-slate-400">or credentials</span>
                <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                {(['signin', 'activate', 'reset'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setMode(m);
                      clearAuthError();
                      setInfoMsg(null);
                    }}
                    className={`flex-1 py-1.5 text-xs font-medium rounded-md transition-colors ${
                      mode === m
                        ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {m === 'signin'
                      ? 'Password'
                      : m === 'activate'
                      ? 'Activate Invite'
                      : 'Reset'}
                  </button>
                ))}
              </div>

              <form onSubmit={handleEmailSubmit} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Email Address
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@sespoly.edu.in"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm min-h-[44px]"
                  />
                </div>
                {mode !== 'reset' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Password
                    </label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm min-h-[44px]"
                    />
                  </div>
                )}

                {authError && (
                  <p className="text-xs text-red-600 dark:text-red-400">{authError}</p>
                )}
                {infoMsg && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400">{infoMsg}</p>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[44px]"
                >
                  <KeyRound className="w-4 h-4" />
                  {mode === 'signin'
                    ? 'Sign In with Email'
                    : mode === 'activate'
                    ? 'Set Password & Verify Invite'
                    : 'Send Password Reset Link'}
                </button>
              </form>
            </>
          )}
        </section>
      </main>
    </div>
  );
};
