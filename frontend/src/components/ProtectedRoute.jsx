/**
 * ProtectedRoute props:
 * - roles?: string[] (allowed roles; if omitted, any authenticated user is allowed)
 * - children: React.ReactNode
 */
import React from 'react';
import { Navigate, useLocation, Link } from 'react-router-dom';
import { ShieldAlert, ArrowLeft } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { getRoleHome, ROLE_LABELS } from '../lib/format';
import LoadingSpinner from './LoadingSpinner';

export default function ProtectedRoute({ roles, children }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return <LoadingSpinner fullPage label="Checking secure session…" />;
  }

  if (!user) {
    return <Navigate to="/login" state={{ from: location.pathname + location.search }} replace />;
  }

  if (roles && roles.length > 0 && !roles.includes(user.role)) {
    return (
      <div className="mx-auto max-w-lg py-16 px-4 text-center">
        <div className="civic-card p-8">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-red-50 border border-red-200 text-red-600">
            <ShieldAlert className="h-7 w-7" />
          </div>
          <h1 className="mt-4 text-xl font-bold text-slate-900">Access Restricted</h1>
          <p className="mt-2 text-sm text-slate-600">
            You are signed in as <strong>{ROLE_LABELS[user.role] || user.role}</strong>. This portal section is restricted to authorized personnel only.
          </p>
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Link to={getRoleHome(user.role)} className="btn-primary">
              <ArrowLeft className="h-4 w-4" />
              Go to My Dashboard
            </Link>
            <Link to="/login" className="btn-secondary">
              Switch Account
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return children;
}
