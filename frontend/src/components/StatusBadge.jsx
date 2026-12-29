/**
 * StatusBadge props:
 * - status: string (e.g. 'active', 'pending', 'suspended', 'expired', 'completed', 'high', etc.)
 * - label?: string (override text; defaults to humanized status)
 * - dot?: boolean (show colored status dot, default true)
 * - className?: string
 */
import React from 'react';
import { cn, getStatusClass, humanizeLabel } from '../lib/format';

const DOT_COLORS = {
  active: 'bg-emerald-500',
  verified: 'bg-emerald-500',
  pass: 'bg-emerald-500',
  resolved: 'bg-emerald-500',
  completed: 'bg-emerald-500',
  paid: 'bg-emerald-500',
  approved: 'bg-emerald-500',
  pending: 'bg-amber-500',
  expiring_soon: 'bg-amber-500',
  warning: 'bg-amber-500',
  requested: 'bg-amber-500',
  submitted: 'bg-amber-500',
  medium: 'bg-amber-500',
  open: 'bg-amber-500',
  accepted: 'bg-sky-500',
  arrived: 'bg-indigo-500',
  in_progress: 'bg-blue-500',
  acknowledged: 'bg-sky-500',
  under_investigation: 'bg-indigo-500',
  suspended: 'bg-red-500',
  expired: 'bg-red-500',
  rejected: 'bg-red-500',
  unauthorised: 'bg-red-500',
  unauthorized: 'bg-red-500',
  fail: 'bg-red-500',
  high: 'bg-orange-500',
  critical: 'bg-red-600',
  unpaid: 'bg-red-500',
};

export default function StatusBadge({ status, label, dot = true, className }) {
  const key = String(status || '').toLowerCase();
  const dotClass = DOT_COLORS[key] || 'bg-slate-400';

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap',
        getStatusClass(key),
        className
      )}
    >
      {dot && <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', dotClass)} />}
      {label || humanizeLabel(status)}
    </span>
  );
}
