import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

export function formatINR(amount, decimals = 0) {
  const num = Number(amount ?? 0);
  if (!Number.isFinite(num)) return '₹0';
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(num);
}

export function formatDate(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatTimeAgo(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diffSec < 60) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

export function daysUntil(dateStr) {
  if (!dateStr) return null;
  const target = new Date(dateStr);
  if (Number.isNaN(target.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  target.setHours(0, 0, 0, 0);
  return Math.round((target - today) / (1000 * 60 * 60 * 24));
}

export function humanizeLabel(value) {
  if (!value) return '—';
  return String(value)
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export const STATUS_STYLES = {
  // Verification / Registration / Permits
  active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  verified: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  pass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  resolved: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  paid: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  approved: 'bg-emerald-50 text-emerald-700 border-emerald-200',

  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  expiring_soon: 'bg-amber-50 text-amber-800 border-amber-200',
  warning: 'bg-amber-50 text-amber-800 border-amber-200',
  requested: 'bg-amber-50 text-amber-800 border-amber-200',
  submitted: 'bg-amber-50 text-amber-800 border-amber-200',
  medium: 'bg-amber-50 text-amber-800 border-amber-200',
  open: 'bg-amber-50 text-amber-800 border-amber-200',

  accepted: 'bg-sky-50 text-sky-700 border-sky-200',
  arrived: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  in_progress: 'bg-blue-50 text-blue-700 border-blue-200',
  acknowledged: 'bg-sky-50 text-sky-700 border-sky-200',
  under_investigation: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  low: 'bg-slate-100 text-slate-700 border-slate-200',
  dismissed: 'bg-slate-100 text-slate-600 border-slate-200',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
  closed: 'bg-slate-100 text-slate-600 border-slate-200',

  suspended: 'bg-red-50 text-red-700 border-red-200',
  expired: 'bg-red-50 text-red-700 border-red-200',
  rejected: 'bg-red-50 text-red-700 border-red-200',
  unauthorised: 'bg-red-50 text-red-700 border-red-200',
  unauthorized: 'bg-red-50 text-red-700 border-red-200',
  fail: 'bg-red-50 text-red-700 border-red-200',
  high: 'bg-orange-50 text-orange-700 border-orange-200',
  critical: 'bg-red-100 text-red-800 border-red-300',
  unpaid: 'bg-red-50 text-red-700 border-red-200',

  // e-Challan lifecycle statuses
  detected: 'bg-slate-100 text-slate-700 border-slate-200',
  pending_officer_review: 'bg-amber-50 text-amber-800 border-amber-200',
  officer_rejected: 'bg-slate-100 text-slate-600 border-slate-200',
  issued: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  contested: 'bg-orange-50 text-orange-800 border-orange-200',
  under_hearing: 'bg-sky-50 text-sky-800 border-sky-200',
  hearing_scheduled: 'bg-sky-50 text-sky-800 border-sky-200',
  referred_to_court: 'bg-red-50 text-red-800 border-red-200',
  paid_compounded: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  cancelled_after_hearing: 'bg-slate-100 text-slate-600 border-slate-300',
  upheld_cancelled: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  under_review: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  pending_legal_approval: 'bg-amber-50 text-amber-800 border-amber-200',
};

export function getStatusClass(status) {
  const key = String(status || '').toLowerCase();
  return STATUS_STYLES[key] || 'bg-slate-100 text-slate-700 border-slate-200';
}

export function getRoleHome(role) {
  switch (role) {
    case 'police':
      return '/police';
    case 'admin':
      return '/admin';
    case 'driver':
      return '/driver';
    case 'passenger':
    default:
      return '/passenger';
  }
}

export const ROLE_LABELS = {
  passenger: 'Citizen / Passenger',
  driver: 'Auto Driver',
  police: 'Traffic Police',
  admin: 'System Admin',
};

export const GRIEVANCE_CATEGORY_LABELS = {
  overcharging: 'Overcharging',
  refusal_of_service: 'Refusal of Service',
  misconduct: 'Driver Misconduct',
  unsafe_driving: 'Unsafe Driving',
  permit_mismatch: 'Permit / QR Mismatch',
  suspicious_activity: 'Suspicious Activity',
  other: 'Other',
};

// Shivamogga default coordinates & quick preset coordinates
export const SHIVAMOGGA_CENTER = [13.9299, 75.5681];
export const CITY_BUS_STAND = {
  name: 'City Bus Stand (KSRTC)',
  area: 'Gandhi Bazaar',
  lat: 13.9325,
  lng: 75.5681,
};
export const JNNCE_COLLEGE = {
  name: 'JNNCE Campus Stand',
  area: 'Navule',
  lat: 13.9675,
  lng: 75.5788,
};
export const KUVEMPU_UNIVERSITY = {
  name: 'Kuvempu University Shankaraghatta',
  area: 'Shankaraghatta',
  lat: 13.7336,
  lng: 75.6305,
};
