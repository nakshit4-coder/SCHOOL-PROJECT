import React, { useEffect, useState } from 'react';
import { ArrowLeft, GraduationCap, KeyRound, Lock, Mail, UserPlus } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { resolveApiUrl } from '../../lib/firebase';

interface DemoAccount {
  roleKey: string;
  label: string;
  email: string;
}

export function LoginPortal({
  initialRoleTab = 'staff',
  onBackHome,
}: {
  initialRoleTab?: string;
  onBackHome: () => void;
}) {
  const {
    loginWithCredentials,
    loginWithSupabaseCredentials,
    loginWithGooglePopup,
    registerParentAccount,
    supabaseEnabled,
    loading,
    pushToast,
  } = useAuth();
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [roleTab, setRoleTab] = useState<string>(initialRoleTab);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Parent self-registration
  const [regForm, setRegForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    address: '',
  });

  // Password reset
  const [resetEmail, setResetEmail] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [demoResetTokenHint, setDemoResetTokenHint] = useState<string | null>(null);

  // Demo Mode Accounts
  const [demoMode, setDemoMode] = useState(false);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);

  useEffect(() => {
    fetch(resolveApiUrl('/api/auth/demo-accounts'))
      .then((r) => r.json())
      .then((json) => {
        setDemoMode(Boolean(json.demoMode));
        setDemoAccounts(json.accounts || []);
      })
      .catch(() => {});
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await loginWithCredentials(email, password);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Sign-in failed.');
    }
  };

  const handleGoogleSignIn = async () => {
    try {
      await loginWithGooglePopup();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Google Sign-In failed.');
    }
  };

  const handleRegisterParent = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await registerParentAccount(regForm);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Registration failed.');
    }
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch(resolveApiUrl('/api/auth/password-reset/request'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resetEmail }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      if (json.demoResetToken) {
        setDemoResetTokenHint(json.demoResetToken);
        setResetToken(json.demoResetToken);
      }
      pushToast('info', json.message);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Reset request failed.');
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch(resolveApiUrl('/api/auth/password-reset/confirm'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: resetToken, newPassword: resetPassword }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      pushToast('success', json.message);
      setMode('login');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Password reset failed.');
    }
  };

  const handleDemoQuickFill = async (account: DemoAccount) => {
    setEmail(account.email);
    setPassword('RoyalDemo#2026');
    try {
      await loginWithCredentials(account.email, 'RoyalDemo#2026');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Demo login failed.');
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 dark:bg-slate-950">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-[#0f2347] dark:text-slate-300 dark:hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to School Website
        </button>
        <div className="flex items-center gap-2 text-sm font-semibold text-[#0f2347] dark:text-white">
          <GraduationCap className="h-5 w-5 text-[#c6922c]" />
          Royal International School ERP
        </div>
      </div>

      <div className="mx-auto my-auto grid w-full max-w-5xl gap-8 px-4 py-8 sm:px-6 lg:grid-cols-12">
        {/* Left Auth Card */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:col-span-7 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-4 dark:border-slate-800">
            <div>
              <h1 className="font-display text-xl font-bold text-[#0f2347] dark:text-white">
                {mode === 'login'
                  ? 'Portal Sign In'
                  : mode === 'register'
                  ? 'Parent Portal Registration'
                  : 'Reset Password'}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Role-based secure access for Management, Staff, Parents & Students
              </p>
            </div>
            <div className="flex gap-2 text-xs font-medium">
              <button
                type="button"
                onClick={() => setMode('login')}
                className={mode === 'login' ? 'font-bold text-[#0f2347] underline dark:text-[#c6922c]' : 'text-slate-500'}
              >
                Sign In
              </button>
              <span className="text-slate-300">·</span>
              <button
                type="button"
                onClick={() => setMode('register')}
                className={mode === 'register' ? 'font-bold text-[#0f2347] underline dark:text-[#c6922c]' : 'text-slate-500'}
              >
                Parent Sign Up
              </button>
            </div>
          </div>

          {mode === 'login' && (
            <div className="mt-5 space-y-5">
              <div className="grid grid-cols-3 rounded-lg bg-slate-100 p-1 text-xs font-semibold dark:bg-slate-800">
                {[
                  ['parent', 'Parent Portal'],
                  ['student', 'Student Portal'],
                  ['staff', 'Staff & Admin'],
                ].map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setRoleTab(key)}
                    className={`rounded-md py-2 transition ${
                      roleTab === key
                        ? 'bg-white text-[#0f2347] shadow-xs dark:bg-slate-950 dark:text-white'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Email Address</label>
                  <div className="relative mt-1">
                    <Mail className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                    <input
                      required
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@royalschool.demo"
                      className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">Password</label>
                    <button
                      type="button"
                      onClick={() => setMode('reset')}
                      className="text-xs font-medium text-[#0f2347] hover:underline dark:text-sky-400"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative mt-1">
                    <Lock className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                    <input
                      required
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm dark:border-slate-700 dark:bg-slate-950"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg bg-[#0f2347] py-2.5 text-sm font-semibold text-white hover:bg-[#1a3668] disabled:opacity-50"
                >
                  {loading ? 'Signing in...' : 'Sign In to ERP'}
                </button>
              </form>

              <div className="relative flex items-center py-1">
                <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
                <span className="mx-3 text-[11px] font-medium text-slate-400 uppercase">Or</span>
                <div className="flex-grow border-t border-slate-200 dark:border-slate-800" />
              </div>

              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Continue with Google Workspace / Firebase Auth
              </button>

              {supabaseEnabled && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={async () => {
                    if (!email || !password) {
                      pushToast('info', 'Enter your Supabase Auth email and password above first.');
                      return;
                    }
                    try {
                      await loginWithSupabaseCredentials(email, password);
                    } catch (err) {
                      pushToast('error', err instanceof Error ? err.message : 'Supabase sign-in failed.');
                    }
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50/70 py-2.5 text-sm font-medium text-emerald-900 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
                >
                  Sign In with Supabase Auth
                </button>
              )}
            </div>
          )}

          {mode === 'register' && (
            <form onSubmit={handleRegisterParent} className="mt-5 space-y-3.5">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium">Parent Full Name *</label>
                  <input
                    required
                    value={regForm.fullName}
                    onChange={(e) => setRegForm({ ...regForm, fullName: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium">Phone Number *</label>
                  <input
                    required
                    value={regForm.phone}
                    onChange={(e) => setRegForm({ ...regForm, phone: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium">Email Address *</label>
                <input
                  required
                  type="email"
                  value={regForm.email}
                  onChange={(e) => setRegForm({ ...regForm, email: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Password (min 8 chars) *</label>
                <input
                  required
                  minLength={8}
                  type="password"
                  value={regForm.password}
                  onChange={(e) => setRegForm({ ...regForm, password: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-xs font-medium">Residential Address</label>
                <input
                  value={regForm.address}
                  onChange={(e) => setRegForm({ ...regForm, address: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0f2347] py-2.5 text-sm font-semibold text-white hover:bg-[#1a3668]"
              >
                <UserPlus className="h-4 w-4" />
                Create Parent Account
              </button>
            </form>
          )}

          {mode === 'reset' && (
            <div className="mt-5 space-y-5">
              <form onSubmit={handleRequestReset} className="space-y-3">
                <label className="block text-xs font-medium">1. Request Password Reset Token</label>
                <div className="flex gap-2">
                  <input
                    required
                    type="email"
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    placeholder="Enter account email"
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-slate-800 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-700"
                  >
                    Send Token
                  </button>
                </div>
                {demoResetTokenHint && (
                  <p className="rounded bg-amber-50 p-2 font-mono text-[11px] text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                    Demo Mode Reset Token: {demoResetTokenHint}
                  </p>
                )}
              </form>

              <form onSubmit={handleConfirmReset} className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
                <label className="block text-xs font-medium">2. Confirm Token & Set New Password</label>
                <input
                  required
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  placeholder="Reset token"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                />
                <input
                  required
                  minLength={8}
                  type="password"
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  placeholder="New password (min 8 chars)"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
                <button
                  type="submit"
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#0f2347] py-2 text-sm font-semibold text-white"
                >
                  <KeyRound className="h-4 w-4" />
                  Confirm Password Reset
                </button>
              </form>
            </div>
          )}
        </div>

        {/* Right Demo Mode Quick-Switch Panel (only shown when Demo Mode is enabled) */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
          <div className="text-xs font-semibold tracking-wider text-[#c6922c] uppercase">
            {demoMode ? 'Demo Mode Active' : 'Production Access'}
          </div>
          <h2 className="mt-1 font-display text-lg font-bold text-[#0f2347] dark:text-white">
            {demoMode ? '8-Role Interactive Sandbox' : 'Authorized Personnel Only'}
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
            {demoMode
              ? 'Select any seeded role below to sign in using real backend authentication and test strict RBAC isolation across portals. (Disable Demo Mode anytime in School Settings).'
              : 'Demo quick-fill accounts are disabled. Sign in with your institutional credentials or Google account.'}
          </p>

          {demoMode && (
            <div className="mt-4 space-y-2">
              {demoAccounts.map((acc) => (
                <button
                  key={acc.roleKey}
                  type="button"
                  disabled={loading}
                  onClick={() => handleDemoQuickFill(acc)}
                  className="flex w-full items-center justify-between rounded-lg border border-slate-200 px-3.5 py-2.5 text-left transition hover:border-[#0f2347] hover:bg-slate-50 dark:border-slate-800 dark:hover:border-[#c6922c] dark:hover:bg-slate-800/60"
                >
                  <div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">{acc.label}</div>
                    <div className="font-mono text-[11px] text-slate-500">{acc.email}</div>
                  </div>
                  <span className="text-xs font-semibold text-[#0f2347] dark:text-[#c6922c]">Sign in →</span>
                </button>
              ))}
              <div className="pt-2 font-mono text-[11px] text-slate-500">
                Demo credential password: <span className="font-semibold">RoyalDemo#2026</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
