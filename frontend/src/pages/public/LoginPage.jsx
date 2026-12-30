import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LogIn,
  ShieldCheck,
  User,
  Car,
  AlertTriangle,
  Settings,
  ArrowLeft,
  Eye,
  EyeOff,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import { BrandLogo } from '../../components/Layout';
import { useAuth } from '../../lib/auth';
import { useToast } from '../../lib/toast';
import { api } from '../../lib/api';
import { getRoleHome, ROLE_LABELS } from '../../lib/format';

const FALLBACK_DEMOS = [
  {
    label: 'Passenger',
    name: 'Ananya Rao',
    email: 'passenger@shivamogga.demo',
    role: 'passenger',
    note: 'Book prepaid autos, receipts & complaints',
  },
  {
    label: 'Active Driver',
    name: 'Ramesh Gowda',
    email: 'driver1@shivamogga.demo',
    role: 'driver',
    note: 'KA-14-A-4821 • City Bus Stand • Verified',
  },
  {
    label: 'Expiring Permit Driver',
    name: 'Mahesh Shetty',
    email: 'driver3@shivamogga.demo',
    role: 'driver',
    note: 'KA-14-C-7732 • Permit expiring soon alert',
  },
  {
    label: 'Suspended Driver (Demo)',
    name: 'Kiran Kumar',
    email: 'driver4@shivamogga.demo',
    role: 'driver',
    note: 'KA-14-D-9045 • Suspended / Repeat complaints',
  },
  {
    label: 'Traffic Police',
    name: 'PSI Raghavendra M',
    email: 'police@shivamogga.demo',
    role: 'police',
    note: 'Badge SMG-TP-104 • Command Center',
  },
  {
    label: 'System Admin',
    name: 'ACP Kavitha Bhat',
    email: 'admin@shivamogga.demo',
    role: 'admin',
    note: 'Users, audit trail & system settings',
  },
];

function getDemoCardMeta(acct) {
  const email = String(acct.email || '').toLowerCase();
  if (acct.role === 'police') {
    return { icon: ShieldCheck, badge: 'bg-navy-100 text-navy-900', tag: 'Traffic Police' };
  }
  if (acct.role === 'admin') {
    return { icon: Settings, badge: 'bg-purple-100 text-purple-800', tag: 'Admin' };
  }
  if (acct.role === 'driver') {
    const descText = `${acct.note || ''} ${acct.badge || ''} ${acct.description || ''}`.toLowerCase();
    if (email.includes('driver4') || descText.includes('suspend')) {
      return { icon: AlertTriangle, badge: 'bg-red-100 text-red-800', tag: acct.badge || 'Suspended' };
    }
    if (email.includes('driver3') || descText.includes('expir')) {
      return { icon: Clock, badge: 'bg-amber-100 text-amber-800', tag: acct.badge || 'Expiring Permit' };
    }
    if (email.includes('driver5') || descText.includes('pending')) {
      return { icon: Car, badge: 'bg-slate-200 text-slate-700', tag: acct.badge || 'Pending' };
    }
    return { icon: CheckCircle2, badge: 'bg-emerald-100 text-emerald-800', tag: acct.badge || 'Active Driver' };
  }
  return { icon: User, badge: 'bg-sky-100 text-sky-800', tag: 'Passenger' };
}

export default function LoginPage() {
  const { login } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const fromPath = location.state?.from;
  const isPolicePortal = new URLSearchParams(location.search).get('portal') === 'police';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [demos, setDemos] = useState(FALLBACK_DEMOS);
  const [demoPassword, setDemoPassword] = useState('Demo@1234');

  useEffect(() => {
    api
      .get('/api/auth/demo-accounts')
      .then((res) => {
        const list = Array.isArray(res) ? res : res?.accounts || res?.demo_accounts || [];
        if (res?.password || res?.default_password || res?.password_hint) {
          setDemoPassword(res.password || res.default_password || res.password_hint);
        }
        if (list.length > 0) {
          setDemos(list);
        }
      })
      .catch(() => {
        // use fallback list silently
      });
  }, []);

  const performLogin = async (targetEmail, targetPassword) => {
    setError('');
    setSubmitting(true);
    try {
      const data = await login(targetEmail.trim(), targetPassword);
      const role = data?.user?.role || 'passenger';
      toast.success(`Welcome back, ${data?.user?.full_name || 'User'}!`);
      navigate(fromPath || getRoleHome(role), { replace: true });
    } catch (err) {
      setError(err?.message || 'Invalid email or password.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    performLogin(email, password);
  };

  const handleQuickDemo = (acct, signInNow = false) => {
    const pwd = acct.password || demoPassword || 'Demo@1234';
    setEmail(acct.email);
    setPassword(pwd);
    setError('');
    if (signInNow) {
      performLogin(acct.email, pwd);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <header className="glass-surface sticky top-0 z-20 border-b border-white/70">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link to="/">
            <BrandLogo />
          </Link>
          <Link to="/" className="btn-secondary py-2 px-3 text-xs">
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Home
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-12">
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          {/* Login Form */}
          <div className="lg:col-span-5">
            <div className="civic-card-3d p-6 sm:p-8">
              <div className="mb-6">
                {isPolicePortal ? (
                  <>
                    <div className="inline-flex items-center gap-1.5 rounded-full bg-navy-900 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-auto-300">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Restricted Official Access
                    </div>
                    <h1 className="mt-2 text-2xl font-extrabold text-navy-900">
                      Traffic Police Portal
                    </h1>
                    <p className="mt-1 text-sm text-slate-500">
                      Private officer &amp; administrator sign-in. Accounts are issued privately by the department.
                    </p>
                  </>
                ) : (
                  <>
                    <p className="text-xs font-bold uppercase tracking-wider text-auto-600">Secure Portal Access</p>
                    <h1 className="mt-1 text-2xl font-extrabold text-navy-900">Sign In to NammaAuto</h1>
                    <p className="mt-1 text-sm text-slate-500">
                      Access Passenger, Driver, Traffic Police, or Admin dashboards.
                    </p>
                  </>
                )}
              </div>

              {error && (
                <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
                  {error}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label htmlFor="login-email" className="label-text">Email Address</label>
                  <input
                    id="login-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@shivamogga.demo"
                    className="input-field"
                    autoComplete="email"
                  />
                </div>

                <div>
                  <label htmlFor="login-password" className="label-text">Password</label>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPass ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="input-field pr-10"
                      autoComplete="current-password"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((p) => !p)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-slate-400 hover:text-slate-700"
                      aria-label={showPass ? 'Hide password' : 'Show password'}
                    >
                      {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <button type="submit" disabled={submitting} className="btn-primary w-full py-3">
                  <LogIn className="h-4 w-4" />
                  {submitting ? 'Signing in…' : 'Sign In'}
                </button>
              </form>

              <div className="mt-6 border-t border-slate-100 pt-4 text-center text-xs text-slate-600 space-y-2">
                {isPolicePortal ? (
                  <p>
                    Passenger or Driver?{' '}
                    <Link to="/login" className="font-bold text-navy-900 hover:underline">
                      Go to Citizen &amp; Driver Login →
                    </Link>
                  </p>
                ) : (
                  <>
                    <p>
                      New user?{' '}
                      <Link to="/register" className="font-bold text-navy-900 hover:underline">
                        Register (Passenger / Driver)
                      </Link>
                    </p>
                    <p>
                      Authorized Officer?{' '}
                      <Link to="/login?portal=police" className="font-bold text-navy-900 hover:underline">
                        Traffic Police Portal →
                      </Link>
                    </p>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Demo Quick Fill Panel */}
          <div className="lg:col-span-7">
            <div className="civic-card-3d p-6 sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
                <div>
                  <span className="inline-flex rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-900">
                    Hackathon Demo Accounts
                  </span>
                  <h2 className="mt-1.5 text-lg font-extrabold text-navy-900">
                    One-Click Demo Quick Fill
                  </h2>
                  <p className="text-xs text-slate-500">
                    Sample fictional accounts only. Shared password:{' '}
                    <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-semibold text-navy-900">
                      {demoPassword}
                    </code>
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {(isPolicePortal
                  ? demos.filter((a) => a.role === 'police' || a.role === 'admin')
                  : demos
                ).map((acct) => {
                  const meta = getDemoCardMeta(acct);
                  const Icon = meta.icon;
                  const displayName = acct.full_name || acct.name || acct.label || ROLE_LABELS[acct.role];
                  const subNote = acct.note || acct.description || acct.status || ROLE_LABELS[acct.role];
                  return (
                    <div
                      key={acct.email}
                      className="flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-gradient-to-b from-white to-slate-50/90 p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.95),0_2px_0_rgba(15,41,66,0.04),0_8px_18px_-10px_rgba(15,41,66,0.16)] transition hover:-translate-y-1 hover:border-navy-300 hover:shadow-[inset_0_1px_0_rgba(255,255,255,1),0_4px_0_rgba(15,41,66,0.06),0_16px_28px_-12px_rgba(15,41,66,0.22)]"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${meta.badge}`}>
                              <Icon className="h-4 w-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-bold text-slate-900">{displayName}</p>
                              <p className="truncate text-[11px] font-medium text-slate-500">
                                {meta.tag}
                              </p>
                            </div>
                          </div>
                        </div>
                        <p className="mt-2 font-mono text-[11px] text-navy-800 truncate">{acct.email}</p>
                        {subNote && (
                          <p className="mt-1 text-[11px] text-slate-600 line-clamp-2">{subNote}</p>
                        )}
                      </div>

                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleQuickDemo(acct, false)}
                          className="btn-secondary flex-1 py-1.5 px-2 text-xs"
                          disabled={submitting}
                        >
                          Fill
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickDemo(acct, true)}
                          className="btn-primary flex-1 py-1.5 px-2 text-xs"
                          disabled={submitting}
                        >
                          Login →
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
