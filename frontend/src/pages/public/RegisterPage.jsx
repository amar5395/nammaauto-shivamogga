import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { UserPlus, ArrowLeft, ShieldCheck, User, Car, Lock } from 'lucide-react';
import { BrandLogo } from '../../components/Layout';
import { useAuth } from '../../lib/auth';
import { useToast } from '../../lib/toast';

export default function RegisterPage() {
  const { register } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    full_name: '',
    email: '',
    phone: '',
    password: '',
    confirm_password: '',
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const update = (field) => (e) => setForm((p) => ({ ...p, [field]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (form.password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    if (form.password !== form.confirm_password) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await register({
        full_name: form.full_name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        password: form.password,
      });
      toast.success('Account created! Welcome to NammaAuto Shivamogga.');
      navigate('/passenger', { replace: true });
    } catch (err) {
      setError(err?.message || 'Registration failed. Please check your details.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link to="/">
            <BrandLogo />
          </Link>
          <Link to="/login" className="btn-secondary py-2 px-3 text-xs">
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Sign In
          </Link>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-lg flex-1 items-center px-4 py-10">
        <div className="civic-card w-full p-6 sm:p-8">
          <div className="mb-6 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-navy-900 text-auto-400">
              <UserPlus className="h-6 w-6" />
            </div>
            <h1 className="mt-3 text-2xl font-extrabold text-navy-900">Create Account</h1>
            <p className="mt-1 text-sm text-slate-500">
              Select Passenger or Driver account below.
            </p>
          </div>

          {/* Account Type Switcher: ONLY Passenger & Driver (NO Police self-registration) */}
          <div className="mb-5 grid grid-cols-2 gap-2 rounded-2xl bg-slate-100 p-1.5">
            <div className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-navy-900 px-3 py-2 text-xs font-bold text-white shadow-sm">
              <User className="h-3.5 w-3.5" />
              Passenger Account
            </div>
            <Link
              to="/driver-register"
              className="inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 hover:bg-white hover:text-amber-700 transition"
            >
              <Car className="h-3.5 w-3.5" />
              Driver Account
            </Link>
          </div>

          {error && (
            <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="reg-name" className="label-text">Full Name</label>
              <input
                id="reg-name"
                type="text"
                required
                value={form.full_name}
                onChange={update('full_name')}
                placeholder="e.g. Rohan Kulkarni"
                className="input-field"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="reg-email" className="label-text">Email Address</label>
                <input
                  id="reg-email"
                  type="email"
                  required
                  value={form.email}
                  onChange={update('email')}
                  placeholder="rohan@example.com"
                  className="input-field"
                />
              </div>
              <div>
                <label htmlFor="reg-phone" className="label-text">Mobile Number</label>
                <input
                  id="reg-phone"
                  type="tel"
                  required
                  value={form.phone}
                  onChange={update('phone')}
                  placeholder="9876543210"
                  className="input-field"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="reg-pass" className="label-text">Password</label>
                <input
                  id="reg-pass"
                  type="password"
                  required
                  minLength={6}
                  value={form.password}
                  onChange={update('password')}
                  placeholder="Min. 6 characters"
                  className="input-field"
                />
              </div>
              <div>
                <label htmlFor="reg-confirm" className="label-text">Confirm Password</label>
                <input
                  id="reg-confirm"
                  type="password"
                  required
                  value={form.confirm_password}
                  onChange={update('confirm_password')}
                  placeholder="Repeat password"
                  className="input-field"
                />
              </div>
            </div>

            <button type="submit" disabled={submitting} className="btn-primary w-full py-3">
              <UserPlus className="h-4 w-4" />
              {submitting ? 'Creating Account…' : 'Create Passenger Account'}
            </button>
          </form>

          <div className="mt-5 flex items-center gap-2 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-[11px] text-emerald-800">
            <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
            Passwords are salted &amp; hashed securely. Demo environment — please use fictional details.
          </div>

          <div className="mt-5 text-center text-xs text-slate-600 space-y-2">
            <p>
              Already have an account?{' '}
              <Link to="/login" className="font-bold text-navy-900 hover:underline">
                Sign In
              </Link>
            </p>
            <p className="inline-flex items-center justify-center gap-1 text-[11px] text-slate-500">
              <Lock className="h-3 w-3 shrink-0" />
              Traffic Police accounts are issued privately —{' '}
              <Link to="/login?portal=police" className="font-bold text-navy-900 hover:underline">
                Traffic Police Portal →
              </Link>
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
