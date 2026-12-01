import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'motion/react';
import {
  ArrowRight,
  Building2,
  Eye,
  EyeOff,
  HardHat,
  KeyRound,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Truck,
} from 'lucide-react';
import { apiRequest } from '../../lib/api.ts';
import { titleCase } from '../../lib/format.ts';
import { useAuth } from '../../context/AuthContext.tsx';
import { useToast } from '../../context/ToastContext.tsx';
import { PublicLayout } from '../../components/PublicLayout.tsx';
import { StatusBadge } from '../../components/StatusBadge.tsx';

interface DemoAccount {
  id: string;
  name: string;
  email: string;
  role: string;
  businessName: string;
  isRestricted: boolean;
}

export function LoginPage() {
  const { login, loading } = useAuth();
  const { pushToast } = useToast();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [error, setError] = useState('');
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);

  useEffect(() => {
    apiRequest<{ isDemoEnvironment: boolean; accounts: DemoAccount[] }>('/api/auth/demo-accounts')
      .then((res) => setDemoAccounts(res.accounts || []))
      .catch(() => setDemoAccounts([]));
  }, []);

  const submitLogin = async (targetEmail: string, targetPass: string) => {
    setError('');
    try {
      await login(targetEmail, targetPass);
      pushToast({
        tone: 'success',
        title: 'Signed in to FleetBridge',
        description: `Workspace session authenticated for ${targetEmail}.`,
      });
      navigate('/dashboard');
    } catch (err) {
      setError((err as Error).message || 'Unable to sign in.');
    }
  };

  const handleForm = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitLogin(email, password);
  };

  return (
    <PublicLayout darkHeader>
      <section className="bg-[#0B1726] text-white border-b border-white/10">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-10">
          <div className="max-w-2xl">
            <div className="text-xs font-semibold uppercase tracking-wider text-[#EA580C]">
              Commercial Workspace Access
            </div>
            <h1 className="mt-2 font-display text-2xl sm:text-3xl font-extrabold tracking-tight">
              Sign in to manage dumpers, projects, agreements, and verified settlements.
            </h1>
          </div>
        </div>
      </section>

      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Login Form */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25 }}
            className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-6 sm:p-8"
          >
            <div className="flex items-center gap-2.5">
              <div className="rounded-lg bg-[#0B1726] p-2 text-[#EA580C]">
                <Lock className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="font-display text-xl font-bold text-[#10243A]">Account Sign In</h2>
                <p className="text-xs text-slate-500">
                  Owner, Contractor, Company Manager, or Platform Admin
                </p>
              </div>
            </div>

            <form onSubmit={handleForm} className="mt-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Work Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@company.in"
                  className="fb-input"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-slate-700">Password</label>
                  <Link
                    to="/forgot-password"
                    className="text-xs font-medium text-[#EA580C] hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
                <div className="relative">
                  <input
                    type={showPass ? 'text' : 'password'}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="fb-input pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    aria-label={showPass ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-slate-400 hover:text-slate-700"
                  >
                    {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-[#DC2626]">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#EA580C] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#C2410C] transition-colors disabled:opacity-60"
              >
                <span>{loading ? 'Authenticating...' : 'Sign In to Workspace'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>

            <div className="mt-6 pt-5 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
              <span>New to FleetBridge?</span>
              <Link to="/register" className="font-semibold text-[#10243A] hover:text-[#EA580C]">
                Create a business account →
              </Link>
            </div>
          </motion.div>

          {/* Demo Accounts Switcher */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: 0.05 }}
            className="lg:col-span-7 bg-white rounded-xl border border-slate-200 p-6 sm:p-8"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div>
                <h2 className="font-display text-lg font-bold text-[#10243A]">
                  Interactive Role Sandbox
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Click any pre-seeded role to inspect live database workflows in one step.
                </p>
              </div>
              <span className="font-mono text-xs bg-slate-100 border border-slate-200 rounded-md px-2.5 py-1 text-slate-700">
                Password: FleetBridge@2026
              </span>
            </div>

            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-950 flex items-start gap-2.5">
              <ShieldCheck className="h-4 w-4 text-[#D97706] shrink-0 mt-0.5" />
              <span>
                Contractor 1 (Arjun Mehta) demonstrates an active cross-owner booking restriction
                triggered by an overdue invoice with Owner A. Resolve or extend it from Invoices.
              </span>
            </div>

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {demoAccounts.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  disabled={loading}
                  onClick={() => submitLogin(acc.email, 'FleetBridge@2026')}
                  className="group text-left rounded-xl border border-slate-200 bg-slate-50/50 p-4 hover:border-[#EA580C] hover:bg-white transition-colors disabled:opacity-60"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-sm font-bold text-[#10243A] group-hover:text-[#EA580C] transition-colors">
                      {acc.name}
                    </div>
                    {acc.isRestricted ? (
                      <StatusBadge status="restricted" label="Restricted" />
                    ) : (
                      <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-[#10243A] whitespace-nowrap">
                        {titleCase(acc.role)}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-600 mt-1 truncate">{acc.businessName}</div>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-slate-500 truncate">
                      {acc.email}
                    </span>
                    <span className="text-[11px] font-semibold text-[#EA580C] opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap">
                      Enter →
                    </span>
                  </div>
                </button>
              ))}
            </div>
          </motion.div>
        </div>
      </div>
    </PublicLayout>
  );
}

export function RegisterPage() {
  const { register, loading } = useAuth();
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialRole = searchParams.get('role');

  const [role, setRole] = useState<'dumper_owner' | 'contractor' | 'company_manager'>(
    initialRole === 'dumper_owner' || initialRole === 'company_manager'
      ? initialRole
      : 'contractor'
  );
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [address, setAddress] = useState('');
  const [gstNumber, setGstNumber] = useState('');
  const [password, setPassword] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await register({
        name,
        email,
        phone,
        password,
        role,
        businessName,
        address,
        gstNumber,
        consentAccepted,
      });
      pushToast({
        tone: 'success',
        title: 'Business account created',
        description: 'Complete your verification profile inside the dashboard.',
      });
      navigate('/dashboard');
    } catch (err) {
      setError((err as Error).message || 'Registration failed.');
    }
  };

  const roleCards = [
    {
      id: 'contractor' as const,
      title: 'Contractor',
      desc: 'Book dumpers across owners & track project allocations',
      icon: HardHat,
    },
    {
      id: 'dumper_owner' as const,
      title: 'Dumper Owner',
      desc: 'List fleet, verify UPI payments & log maintenance',
      icon: Truck,
    },
    {
      id: 'company_manager' as const,
      title: 'Construction Co.',
      desc: 'Multi-user tenant workspace, budgets & internal fleet',
      icon: Building2,
    },
  ];

  return (
    <PublicLayout darkHeader>
      <section className="bg-[#0B1726] text-white border-b border-white/10">
        <div className="max-w-[780px] mx-auto px-4 sm:px-6 py-10">
          <div className="text-xs font-semibold uppercase tracking-wider text-[#EA580C]">
            Business Onboarding
          </div>
          <h1 className="mt-2 font-display text-2xl sm:text-3xl font-extrabold tracking-tight">
            Create Your FleetBridge Commercial Account
          </h1>
          <p className="mt-2 text-sm text-slate-300">
            New accounts enter compliance review before accessing restricted marketplace transactions.
          </p>
        </div>
      </section>

      <div className="max-w-[780px] mx-auto px-4 sm:px-6 py-10">
        <div className="bg-white rounded-xl border border-slate-200 p-6 sm:p-8">
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-2">
                Select Account Role
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {roleCards.map(({ id, title, desc, icon: Icon }) => {
                  const active = role === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setRole(id)}
                      className={`text-left rounded-xl border p-3.5 transition-colors ${
                        active
                          ? 'border-[#EA580C] bg-orange-50/50 text-[#10243A]'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            active ? 'text-[#EA580C]' : 'text-slate-400'
                          }`}
                        />
                        <span className="text-xs font-bold">{title}</span>
                      </div>
                      <div className="mt-1 text-[11px] text-slate-500 leading-snug">{desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Full Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="fb-input"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Phone Number
                </label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98XXXXXXXX"
                  className="fb-input"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Work Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="fb-input"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Password (8+ characters)
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="fb-input"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Business / Firm Name
                </label>
                <input
                  type="text"
                  required
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  className="fb-input"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  GSTIN (Optional)
                </label>
                <input
                  type="text"
                  value={gstNumber}
                  onChange={(e) => setGstNumber(e.target.value)}
                  placeholder="27AAAAA0000A1Z5"
                  className="fb-input font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Registered Yard / Office Address
              </label>
              <input
                type="text"
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="fb-input"
              />
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer rounded-lg border border-slate-200 bg-slate-50 p-3">
              <input
                type="checkbox"
                checked={consentAccepted}
                onChange={(e) => setConsentAccepted(e.target.checked)}
                className="mt-0.5 accent-[#EA580C]"
              />
              <span>
                I accept the FleetBridge{' '}
                <Link to="/terms" className="text-[#EA580C] font-semibold underline">
                  Terms &amp; Conditions
                </Link>{' '}
                and{' '}
                <Link to="/privacy" className="text-[#EA580C] font-semibold underline">
                  Privacy Policy
                </Link>
                , including verified payment accountability enforcement.
              </span>
            </label>

            {error && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-[#DC2626]">
                {error}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
              <Link to="/login" className="text-xs font-semibold text-slate-600 hover:text-[#10243A]">
                Already registered? Sign in →
              </Link>
              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center gap-2 rounded-lg bg-[#EA580C] px-6 py-2.5 text-sm font-semibold text-white hover:bg-[#C2410C] transition-colors disabled:opacity-60"
              >
                <span>{loading ? 'Creating Account...' : 'Create Business Account'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </form>
        </div>
      </div>
    </PublicLayout>
  );
}

export function ForgotPasswordPage() {
  const { pushToast } = useToast();
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [step, setStep] = useState<'request' | 'reset'>('request');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const requestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    try {
      const res = await apiRequest<{ message: string; emailConfigured: boolean; devResetToken?: string }>(
        '/api/auth/forgot-password',
        { method: 'POST', body: { email } }
      );
      setMessage(
        res.devResetToken
          ? `${res.message} Development mode token (SMTP not configured): ${res.devResetToken}`
          : res.message
      );
      if (res.devResetToken) setToken(res.devResetToken);
      setStep('reset');
      pushToast({ tone: 'info', title: 'Password reset initiated' });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const confirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: { token, newPassword },
      });
      setMessage(res.message);
      pushToast({ tone: 'success', title: 'Password updated', description: 'You may now sign in.' });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <PublicLayout darkHeader>
      <div className="max-w-[500px] mx-auto px-4 py-14">
        <div className="bg-white rounded-xl border border-slate-200 p-6 sm:p-8">
          <div className="flex items-center gap-2.5">
            <div className="rounded-lg bg-[#0B1726] p-2 text-[#EA580C]">
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            </div>
            <h1 className="font-display text-xl font-bold text-[#10243A]">Reset Your Password</h1>
          </div>
          {step === 'request' ? (
            <form onSubmit={requestReset} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Account Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="fb-input"
                />
              </div>
              {error && <div className="text-xs text-[#DC2626]">{error}</div>}
              <button
                type="submit"
                className="w-full rounded-lg bg-[#0B1726] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#162C46] transition-colors"
              >
                Request Password Reset
              </button>
            </form>
          ) : (
            <form onSubmit={confirmReset} className="mt-5 space-y-4">
              {message && (
                <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 text-xs text-[#10243A] flex items-start gap-2">
                  <ShieldAlert className="h-4 w-4 shrink-0 text-[#2563EB]" />
                  <span className="break-all">{message}</span>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Reset Token
                </label>
                <input
                  type="text"
                  required
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  className="fb-input font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  New Password
                </label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="fb-input"
                />
              </div>
              {error && <div className="text-xs text-[#DC2626]">{error}</div>}
              <button
                type="submit"
                className="w-full rounded-lg bg-[#EA580C] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#C2410C] transition-colors"
              >
                Update Password
              </button>
              <Link
                to="/login"
                className="block text-center text-xs font-semibold text-[#10243A] hover:text-[#EA580C]"
              >
                Return to Sign In
              </Link>
            </form>
          )}
        </div>
      </div>
    </PublicLayout>
  );
}
