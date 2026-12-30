import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Send,
  X,
  RotateCcw,
  Sparkles,
  Navigation,
  CreditCard,
  Smartphone,
  Building2,
  Wallet,
  CheckCircle2,
  ShieldCheck,
  ShieldAlert,
  Download,
  ExternalLink,
  MapPin,
  AlertTriangle,
  ArrowRight,
  Ticket,
  Loader2,
  QrCode,
  Mic,
  MicOff,
  Star,
  Bell,
  Power,
  Ban,
  Play,
  Flag,
  FileSpreadsheet,
  FileText,
  History,
  IndianRupee,
  RefreshCw,
  ThumbsUp,
  ThumbsDown,
  AlertOctagon,
  Clock,
  CheckCheck,
  Volume2,
  VolumeX,
  BookOpen,
  Users,
  Sliders,
  Save,
  UserCheck,
} from 'lucide-react';
import { api } from '../lib/api';
import { openRazorpayCheckout } from '../lib/razorpay';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import {
  formatINR,
  formatDate,
  formatDateTime,
  formatTimeAgo,
  humanizeLabel,
  ROLE_LABELS,
  GRIEVANCE_CATEGORY_LABELS,
} from '../lib/format';

const PAYMENT_METHODS = [
  { id: 'upi', label: 'UPI', icon: Smartphone },
  { id: 'card', label: 'Card', icon: CreditCard },
  { id: 'netbanking', label: 'NetBank', icon: Building2 },
  { id: 'wallet', label: 'Wallet', icon: Wallet },
];

const DEFAULT_EXPORTS = [
  { label: 'PDF Operations Report', path: '/api/police/reports/export.pdf', filename: 'nammaauto_shivamogga_report.pdf', format: 'PDF' },
  { label: 'Trips CSV', path: '/api/police/reports/export.csv?type=trips', filename: 'nammaauto_trips.csv', format: 'CSV' },
  { label: 'Drivers CSV', path: '/api/police/reports/export.csv?type=drivers', filename: 'nammaauto_drivers.csv', format: 'CSV' },
  { label: 'Complaints CSV', path: '/api/police/reports/export.csv?type=complaints', filename: 'nammaauto_complaints.csv', format: 'CSV' },
  { label: 'Violations CSV', path: '/api/police/reports/export.csv?type=violations', filename: 'nammaauto_violations.csv', format: 'CSV' },
  { label: 'Fares CSV', path: '/api/police/reports/export.csv?type=fares', filename: 'nammaauto_fares.csv', format: 'CSV' },
];

/* -------------------------------------------------------------------------- */
/* Custom Animated Indian Auto-Rickshaw Icon (Turbo)                          */
/* -------------------------------------------------------------------------- */

export function TurboAutoIcon({ className = 'h-7 w-7', thinking = false, glow = true, idle = false }) {
  return (
    <svg
      viewBox="0 0 64 44"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`${className} ${thinking ? 'turbo-rev' : idle ? 'turbo-float' : ''}`}
      aria-hidden="true"
    >
      {/* Speed lines (visible on hover or when thinking) */}
      <g className={thinking ? 'turbo-speed-line' : 'turbo-hover-speed'}>
        <line x1="2" y1="18" x2="10" y2="18" stroke="#fbbf24" strokeWidth="2.4" strokeLinecap="round" />
        <line x1="0" y1="24" x2="8" y2="24" stroke="#f59e0b" strokeWidth="2" strokeLinecap="round" />
        <line x1="4" y1="30" x2="10" y2="30" stroke="#fbbf24" strokeWidth="1.8" strokeLinecap="round" />
      </g>

      {/* Headlight beam cone */}
      {glow && (
        <polygon
          points="54,23 64,18 64,29"
          fill="#fef08a"
          className="turbo-headlight"
        />
      )}

      {/* Amber/Gold Auto Canopy Roof */}
      <path
        d="M15 21V13C15 9.2 18.2 6.5 22 6.5H39C43 6.5 46.2 9.2 47.6 13.4L50 21H15Z"
        fill="#f59e0b"
        stroke="#0f2942"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      {/* Roof highlight ridge */}
      <path d="M20 9.5H39.5" stroke="#fde68a" strokeWidth="2" strokeLinecap="round" />

      {/* Windshield */}
      <path
        d="M37 10.5H43.5C44.8 10.5 45.6 11.4 46.1 12.8L47.8 19.5H37V10.5Z"
        fill="#e0f2fe"
        stroke="#0f2942"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      {/* Side passenger cabin opening */}
      <path
        d="M19 10.5H33V19.5H19V10.5Z"
        fill="#0f2942"
        fillOpacity="0.16"
        stroke="#0f2942"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      {/* Center pillar */}
      <line x1="25.5" y1="10.5" x2="25.5" y2="19.5" stroke="#0f2942" strokeWidth="1.4" />

      {/* Civic Navy Lower Body */}
      <path
        d="M12 21H50.5C53.2 21 54.5 22.8 54.5 25.5V30.5C54.5 32.1 53.2 33 51.5 33H14C12.3 33 11.5 31.8 11.5 30V22.5C11.5 21.6 11.6 21 12 21Z"
        fill="#0f2942"
      />
      {/* Classic Auto Amber Waist Stripe */}
      <rect x="12" y="23.5" width="40" height="3.2" rx="1.4" fill="#f59e0b" />

      {/* Glowing Front Headlight */}
      <circle cx="53.5" cy="24.5" r="2.7" fill="#fef08a" stroke="#f59e0b" strokeWidth="1" />

      {/* Front Fender */}
      <path
        d="M42.5 32.5C43.5 28.8 46.8 27.5 50 28.5"
        stroke="#fbbf24"
        strokeWidth="2.1"
        strokeLinecap="round"
      />

      {/* Rear Wheel */}
      <circle cx="21" cy="34" r="6" fill="#0f172a" stroke="#ffffff" strokeWidth="1.6" />
      <circle cx="21" cy="34" r="2.2" fill="#e2e8f0" />

      {/* Front Wheel */}
      <circle cx="46.5" cy="34" r="6" fill="#0f172a" stroke="#ffffff" strokeWidth="1.6" />
      <circle cx="46.5" cy="34" r="2.2" fill="#e2e8f0" />
    </svg>
  );
}

function AudioWaveform({ className = '' }) {
  const heights = ['h-3', 'h-5', 'h-4', 'h-6', 'h-3.5'];
  const delays = ['0ms', '140ms', '280ms', '180ms', '80ms'];
  return (
    <span className={`inline-flex items-center gap-[3px] ${className}`} aria-hidden="true">
      {heights.map((h, i) => (
        <span
          key={i}
          className={`w-[3px] rounded-full bg-emerald-500 turbo-wave-bar ${h}`}
          style={{ animationDelay: delays[i] }}
        />
      ))}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/* Role- & Page-aware Quick Chips + Welcome                                   */
/* -------------------------------------------------------------------------- */

function getBubblePrompts(role) {
  if (role === 'driver') {
    return [
      'Ask me anything!',
      'Go online or offline',
      'Check incoming rides',
      'View earnings & permit',
      'Tap or speak to Turbo',
    ];
  }
  if (role === 'police' || role === 'admin') {
    return [
      'Ask me anything!',
      'Show live KPIs & alerts',
      'Review pending drivers',
      'Export PDF / CSV reports',
      'Check open grievances',
    ];
  }
  return [
    'Ask me anything!',
    'Try booking an auto',
    'Fare calculation',
    'Verify auto by QR',
    'Check e-Challan status',
    'Speak your task!',
  ];
}

function getRoleChips(role, pathname = '/') {
  if (role === 'driver') {
    const base = [
      { label: 'Go Online / Offline', message: 'Toggle my availability status' },
      { label: 'Incoming Ride Requests', message: 'Show incoming ride requests' },
      { label: 'My Earnings & Permit', message: 'Show my earnings and permit status' },
      { label: 'My QR Code', message: 'Show my QR code' },
      { label: 'Renew Permit', message: 'Request permit renewal' },
      { label: 'Website Guide', message: 'Tell me about NammaAuto website' },
    ];
    if (pathname.startsWith('/driver/qr')) {
      return [base[3], base[4], base[2], base[0], base[1], base[5]];
    }
    return base;
  }

  if (role === 'admin') {
    return [
      { label: 'Police Live Stats', message: 'Show police dashboard stats' },
      { label: 'Manage Users', message: 'List users' },
      { label: 'System Settings', message: 'Show system settings' },
      { label: 'Pending Approvals', message: 'Show pending drivers' },
      { label: 'Open Grievances', message: 'Show open complaints' },
      { label: 'Export PDF / CSV', message: 'Export police reports' },
      { label: 'Audit Logs', message: 'Show recent audit logs' },
    ];
  }

  if (role === 'police') {
    const base = [
      { label: 'Police Live Stats', message: 'Show police dashboard stats' },
      { label: 'Pending Approvals', message: 'Show pending drivers' },
      { label: 'Open Grievances', message: 'Show open complaints' },
      { label: 'Expiring & Repeat Alerts', message: 'Show expiring permits and repeat offenders' },
      { label: 'Export PDF / CSV', message: 'Export police reports' },
      { label: 'Audit Logs', message: 'Show recent audit logs' },
    ];
    if (pathname.startsWith('/police/grievances')) {
      return [base[2], base[3], base[1], base[0], base[4], base[5]];
    }
    if (pathname.startsWith('/police/registrations')) {
      return [base[1], base[3], base[0], base[2], base[4], base[5]];
    }
    return base;
  }

  // Guest & Passenger
  const base = [
    { label: 'Bus Stand → JNNCE (5.2 km • ₹99)', message: 'Book an auto from City Bus Stand to JNNCE College' },
    { label: 'Bus Stand → Railway (1.2 km)', message: 'Book an auto from City Bus Stand to Railway Station' },
    { label: 'Website Guide', message: 'What is NammaAuto Shivamogga and how does it work?' },
    { label: 'Fare Chart', message: 'Show current fare chart' },
    { label: 'Cancel Active Trip', message: 'Cancel my trip' },
    { label: 'File Complaint', message: 'Driver overcharged me ₹500 on my trip' },
    { label: 'Verify Auto QR', message: 'Verify NMA-DRV-4821-ACT' },
    { label: 'My Trips', message: 'Show my recent trips' },
  ];
  if (pathname.startsWith('/verify')) {
    return [base[6], { label: 'Check Suspended Demo', message: 'Verify NMA-DRV-9045-SUS' }, base[0], base[3], base[5], base[2]];
  }
  if (pathname.startsWith('/grievances')) {
    return [base[5], { label: 'My Complaints', message: 'Show my complaints' }, base[3], base[6], base[7], base[2]];
  }
  if (pathname.startsWith('/fare-calculator')) {
    return [base[3], { label: 'Fare: Railway → McGann', message: 'What is the fare from Railway Station to McGann Hospital?' }, base[0], base[1], base[6], base[2]];
  }
  return base;
}

function buildWelcomeMessage(role) {
  if (role === 'driver') {
    return {
      id: 'welcome',
      sender: 'bot',
      intent: 'greeting',
      isWelcome: true,
      reply:
        'Namaskara! I am **Turbo**, your animated auto-rickshaw AI copilot.\n\n**Write or speak** to go online/offline, handle **incoming ride requests**, check **earnings & permit expiry**, view your **QR code**, **report an issue**, or ask anything about NammaAuto.',
      engine_note: 'Turbo calls real NammaAuto REST APIs with strict role-based security.',
    };
  }
  if (role === 'admin') {
    return {
      id: 'welcome',
      sender: 'bot',
      intent: 'greeting',
      isWelcome: true,
      reply:
        'Namaskara, Admin! I am **Turbo**, your full-portal AI copilot.\n\n**Write or speak** to view **live KPIs**, **manage users & roles**, edit **system settings**, approve **drivers**, resolve **grievances**, export **PDF/CSV reports**, or inspect **audit logs**.',
      engine_note: 'Deterministic copilot backed by live SQLite WAL data & immutable audit logging.',
    };
  }
  if (role === 'police') {
    return {
      id: 'welcome',
      sender: 'bot',
      intent: 'greeting',
      isWelcome: true,
      reply:
        'Namaskara, Officer! I am **Turbo**, your Traffic Police command copilot.\n\n**Write or speak** to check **live KPIs**, approve/suspend **drivers**, resolve **open grievances**, check **expiring permits & repeat offenders**, export **PDF/CSV reports**, or inspect **audit logs**.',
      engine_note: 'Deterministic officer copilot backed by live SQLite data & audit trails.',
    };
  }
  return {
    id: 'welcome',
    sender: 'bot',
    intent: 'greeting',
    isWelcome: true,
    reply:
      'Namaskara! I am **Turbo**, your write-or-speak AI copilot for **NammaAuto Shivamogga**.\n\nAsk me **anything about the website** — or just tell me to **book an auto** (*"City Bus Stand to JNNCE College"*), check the **fare chart**, **verify a QR**, **cancel or rate a trip**, or **file a complaint**!',
    engine_note: 'Rule-based copilot calling real backend APIs. Payment step is simulated for demo.',
  };
}

function summarizeForSpeech(text) {
  if (!text) return '';
  const clean = String(text)
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/₹/g, 'rupees ')
    .replace(/→/g, ' to ')
    .replace(/[•|]/g, ', ')
    .replace(/\s+/g, ' ')
    .trim();
  const sentences = clean.split(/(?<=[.!?])\s+/);
  const short = sentences.slice(0, 2).join(' ');
  return short.length > 210 ? `${short.slice(0, 207)}...` : short;
}

// Safe lightweight bold/italic/code renderer (never uses dangerouslySetInnerHTML)
function RichText({ text }) {
  if (!text) return null;
  const lines = String(text).split('\n');
  return (
    <div className="space-y-1 text-[13px] leading-relaxed">
      {lines.map((line, li) => {
        if (!line.trim()) return <div key={li} className="h-1" />;
        const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
        return (
          <p key={li}>
            {parts.map((part, pi) => {
              if (part.startsWith('**') && part.endsWith('**')) {
                return (
                  <strong key={pi} className="font-bold">
                    {part.slice(2, -2)}
                  </strong>
                );
              }
              if (part.startsWith('`') && part.endsWith('`')) {
                return (
                  <code
                    key={pi}
                    className="rounded bg-slate-200/80 px-1 py-0.5 text-[11px] font-mono font-semibold text-navy-900"
                  >
                    {part.slice(1, -1)}
                  </code>
                );
              }
              if (part.startsWith('*') && part.endsWith('*')) {
                return (
                  <em key={pi} className="italic">
                    {part.slice(1, -1)}
                  </em>
                );
              }
              return <React.Fragment key={pi}>{part}</React.Fragment>;
            })}
          </p>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Booking Draft & Prepaid Digital Ticket Cards                               */
/* -------------------------------------------------------------------------- */

function TicketCard({ ticket, onClose, onDownloadPdf }) {
  const [downloading, setDownloading] = useState(false);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await onDownloadPdf(ticket.trip_id, ticket.trip_ref);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="mt-2.5 civic-card-3d overflow-hidden rounded-2xl border border-emerald-200 bg-white">
      <div className="hologram-strip flex items-center justify-between bg-gradient-to-r from-emerald-600 to-teal-600 px-3 py-2 text-white">
        <div className="flex items-center gap-1.5">
          <Ticket className="h-4 w-4" />
          <span className="text-xs font-extrabold tracking-wide uppercase">Prepaid Ticket • Paid</span>
        </div>
        <span className="rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-bold">
          {String(ticket.payment_method || 'UPI').toUpperCase()}
        </span>
      </div>

      <div className="p-3 space-y-2.5 text-xs">
        <div className="flex items-center justify-between gap-2 border-b border-dashed border-slate-200 pb-2">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Ticket Code</p>
            <p className="font-mono text-sm font-black text-navy-900">{ticket.ticket_code}</p>
          </div>
          <div className="text-right">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Amount Paid</p>
            <p className="text-base font-black text-emerald-700">{formatINR(ticket.total_fare, 2)}</p>
          </div>
        </div>

        <div className="space-y-1 text-[11px]">
          <div className="flex items-start gap-1.5">
            <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
            <span className="text-slate-700 font-semibold">{ticket.pickup_name}</span>
          </div>
          <div className="flex items-start gap-1.5">
            <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-auto-500" />
            <span className="text-slate-700 font-semibold">{ticket.drop_name}</span>
          </div>
          <p className="pl-3.5 text-[10px] text-slate-500">
            ~{Number(ticket.distance_km).toFixed(2)} km • ~{ticket.est_duration_min} min • Fare Rule v{ticket.fare_rule_version}
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-50 p-2 text-[10px]">
          <div>
            <span className="text-slate-400 block">Trip Ref</span>
            <span className="font-mono font-bold text-slate-800">{ticket.trip_ref}</span>
          </div>
          <div>
            <span className="text-slate-400 block">Payment Ref</span>
            <span className="font-mono font-bold text-slate-800 truncate block">{ticket.payment_ref}</span>
          </div>
          <div>
            <span className="text-slate-400 block">Assigned Driver</span>
            <span className="font-bold text-slate-800">{ticket.driver_name || 'Queued for Auto'}</span>
          </div>
          <div>
            <span className="text-slate-400 block">Auto Reg. No.</span>
            <span className="inline-block rounded bg-auto-100 border border-auto-300 px-1.5 font-mono font-bold text-navy-900">
              {ticket.vehicle_reg_number || 'Pending'}
            </span>
          </div>
        </div>

        {ticket.qr_image_url && (
          <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-2">
            <img
              src={ticket.qr_image_url}
              alt={`QR ${ticket.driver_qr_token}`}
              className="h-16 w-16 shrink-0 rounded-lg border border-slate-200 bg-white p-0.5"
            />
            <div className="min-w-0">
              <p className="text-[11px] font-bold text-navy-900 flex items-center gap-1">
                <QrCode className="h-3.5 w-3.5 text-emerald-600" />
                Scan to Verify Auto
              </p>
              <p className="text-[10px] text-slate-500 mt-0.5 leading-snug">
                Token: <span className="font-mono font-semibold">{ticket.driver_qr_token}</span>
                <br />
                Zero PII stored inside QR code.
              </p>
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-1.5 pt-0.5">
          <button
            type="button"
            onClick={handleDownload}
            disabled={downloading}
            className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl bg-navy-900 px-2.5 py-2 text-[11px] font-bold text-white hover:bg-navy-800 transition disabled:opacity-60"
          >
            {downloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            PDF Ticket
          </button>
          <Link
            to={ticket.verify_url || '/verify'}
            onClick={onClose}
            className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl border border-emerald-300 bg-emerald-50 px-2.5 py-2 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100 transition"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Verify Auto
          </Link>
        </div>

        {(ticket.over_limit_flag || Number(ticket.excess_distance_km) > 0) && (
          <div className="flex items-start gap-1.5 rounded-xl border border-red-200 bg-red-50 px-2.5 py-1.5 text-[10px] font-bold text-red-900">
            <AlertTriangle className="h-3.5 w-3.5 text-red-600 shrink-0 mt-0.5" />
            <span>
              &gt;{ticket.max_distance_km ?? 10} km Over-Limit • {formatINR(ticket.over_distance_fine ?? 500)} Fine Warning
              {Number(ticket.excess_distance_km) > 0 ? ` (+${Number(ticket.excess_distance_km).toFixed(2)} km excess)` : ''}
            </span>
          </div>
        )}

        <p className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
          Simulated demo payment — no real money charged.
        </p>
      </div>
    </div>
  );
}

function BookingDraftCard({ draft, user, paymentConfig, onPaySuccess, onClose }) {
  const { login } = useAuth();
  const toast = useToast();
  const [payOpen, setPayOpen] = useState(false);
  const [method, setMethod] = useState('upi');
  const [paying, setPaying] = useState(false);
  const [paidDone, setPaidDone] = useState(false);
  const rzpEnabled = Boolean(paymentConfig?.razorpay_enabled);

  const fare = draft.fare || {};
  const payer = draft.payer_info || {
    authenticated: Boolean(user),
    role: user?.role || 'guest',
    name: user?.full_name || null,
    email: user?.email || null,
    can_pay: Boolean(user && user.role !== 'driver'),
  };
  const cannotPayRole = payer.authenticated && payer.can_pay === false;

  const executePayment = async (loginAsDemo = false) => {
    setPaying(true);
    try {
      let sessionUser = user;
      if (loginAsDemo) {
        const logged = await login('passenger@shivamogga.demo', 'Demo@1234');
        sessionUser = logged?.user || sessionUser;
      }
      const tripDraft = {
        pickup_name: draft.pickup_name,
        pickup_lat: draft.pickup_lat,
        pickup_lng: draft.pickup_lng,
        drop_name: draft.drop_name,
        drop_lat: draft.drop_lat,
        drop_lng: draft.drop_lng,
        stand_id: draft.stand_id,
        wait_minutes: draft.wait_minutes || 0,
        luggage_count: draft.luggage_count || 0,
        is_night: draft.is_night,
        notes: 'Booked & paid via Turbo AI Copilot',
      };

      if (rzpEnabled) {
        const order = await api.post('/api/payments/razorpay/create-order', {
          purpose: 'trip',
          trip_draft: tripDraft,
        });
        if (order?.mode === 'razorpay_test' && order?.order_id) {
          const checkoutRes = await openRazorpayCheckout({
            key_id: order.key_id,
            order_id: order.order_id,
            amount_paise: order.amount_paise,
            currency: order.currency || 'INR',
            name: 'NammaAuto Shivamogga',
            description: `${draft.pickup_name} → ${draft.drop_name} (Test Mode)`,
            prefill: {
              name: sessionUser?.full_name || '',
              email: sessionUser?.email || '',
              contact: sessionUser?.phone || '',
            },
            notes: { purpose: 'trip' },
          });
          const res = await api.post('/api/payments/razorpay/verify', {
            purpose: 'trip',
            trip_draft: tripDraft,
            ...checkoutRes,
          });
          setPaidDone(true);
          setPayOpen(false);
          toast.success(`Razorpay Test ticket ${res.ticket.ticket_code} generated!`);
          onPaySuccess(res.ticket);
          return;
        }
      }

      const res = await api.post('/api/bot/pay-and-ticket', {
        ...tripDraft,
        payment_method: method,
      });
      setPaidDone(true);
      setPayOpen(false);
      toast.success(`Ticket ${res.ticket.ticket_code} generated!`);
      onPaySuccess(res.ticket);
    } catch (err) {
      toast.error(err.message || 'Payment failed. Please try again.');
    } finally {
      setPaying(false);
    }
  };

  return (
    <div className="mt-2.5 overflow-hidden rounded-2xl border border-navy-200 bg-white shadow-sm">
      <div className="flex items-center justify-between bg-navy-900 px-3 py-2 text-white">
        <span className="text-[11px] font-bold flex items-center gap-1.5">
          <Navigation className="h-3.5 w-3.5 text-auto-400" />
          Prepaid Trip Summary
        </span>
        <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold">
          Rule v{fare.fare_rule_version}
        </span>
      </div>

      <div className="p-3 space-y-2.5 text-xs">
        <div className="space-y-1 text-[11px]">
          <div className="flex items-center gap-1.5 font-bold text-slate-800">
            <span className="h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
            <span className="truncate">{draft.pickup_name}</span>
          </div>
          <div className="flex items-center gap-1.5 font-bold text-slate-800">
            <span className="h-2 w-2 rounded-full bg-auto-500 shrink-0" />
            <span className="truncate">{draft.drop_name}</span>
          </div>
          <p className="pl-3.5 text-[10px] text-slate-500">
            ~{Number(fare.distance_km).toFixed(2)} km • ~{fare.est_duration_min} min
            {draft.is_night ? ' • Night surcharge applied' : ''}
          </p>
        </div>

        {/* 10 km Max Auto Distance Warning Banner */}
        {(fare.exceeds_max_distance || Number(fare.distance_km) > Number(fare.max_distance_km ?? 10)) && (
          <div className="flex items-start gap-2 rounded-xl border-2 border-red-300 bg-red-50 px-2.5 py-2 text-[10px] text-red-950">
            <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
            <div className="space-y-0.5 leading-snug">
              <p className="font-extrabold uppercase tracking-wide text-red-800">
                Exceeds {fare.max_distance_km ?? 10} km Auto Limit • {formatINR(fare.over_distance_fine ?? 500)} Fine
              </p>
              <p className="text-red-900">
                Distance <strong>{Number(fare.distance_km).toFixed(2)} km</strong> is{' '}
                <strong>
                  +{Number(fare.excess_distance_km ?? (Number(fare.distance_km) - Number(fare.max_distance_km ?? 10))).toFixed(2)} km
                </strong>{' '}
                beyond the authorized limit. A <strong>{formatINR(fare.over_distance_fine ?? 500)}</strong> Traffic Police violation fine applies automatically on completion.
              </p>
            </div>
          </div>
        )}

        {/* Respective Passenger Payer Banner */}
        {payer.authenticated && payer.can_pay ? (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[10px] text-emerald-900 space-y-0.5">
            <div className="flex items-center gap-1.5">
              <UserCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
              <span className="truncate">
                <strong>Paying as:</strong> {payer.name || user?.full_name}{' '}
                <span className="text-emerald-700">({payer.email || user?.email})</span>
              </span>
            </div>
            {(payer.role === 'police' || payer.role === 'admin') && payer.note && (
              <p className="pl-5 text-[9px] text-amber-800">{payer.note}</p>
            )}
          </div>
        ) : !payer.authenticated ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[10px] text-amber-900">
            <strong>Passenger account needed:</strong> Sign in with your passenger account to pay, or use Demo Passenger below.
          </div>
        ) : (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[10px] text-amber-900">
            {payer.note || 'Payment must be made from the respective passenger account.'}
          </div>
        )}

        <div className="rounded-xl bg-slate-50 p-2 space-y-1 text-[11px]">
          <div className="flex justify-between text-slate-600">
            <span>Base fare</span>
            <span className="font-semibold">{formatINR(fare.base_fare, 2)}</span>
          </div>
          {Number(fare.distance_charge) > 0 && (
            <div className="flex justify-between text-slate-600">
              <span>Extra distance ({Number(fare.extra_distance_km).toFixed(2)} km)</span>
              <span className="font-semibold">{formatINR(fare.distance_charge, 2)}</span>
            </div>
          )}
          {Number(fare.luggage_charge) > 0 && (
            <div className="flex justify-between text-slate-600">
              <span>Luggage ({draft.luggage_count})</span>
              <span className="font-semibold">{formatINR(fare.luggage_charge, 2)}</span>
            </div>
          )}
          {Number(fare.night_surcharge) > 0 && (
            <div className="flex justify-between text-amber-700">
              <span>Night surcharge</span>
              <span className="font-semibold">{formatINR(fare.night_surcharge, 2)}</span>
            </div>
          )}
          <div className="flex justify-between text-slate-600">
            <span>Prepaid booth fee</span>
            <span className="font-semibold">{formatINR(fare.prepaid_fee, 2)}</span>
          </div>
          <div className="flex justify-between border-t border-slate-200 pt-1 text-xs font-black text-navy-900">
            <span>Total Payable</span>
            <span>{formatINR(fare.total_fare, 2)}</span>
          </div>
        </div>

        {draft.matched_driver_preview ? (
          <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/70 px-2.5 py-1.5 text-[11px]">
            <div>
              <p className="font-bold text-emerald-900">{draft.matched_driver_preview.name}</p>
              <p className="text-[10px] text-emerald-700">
                {draft.matched_driver_preview.distance_to_pickup_km} km away • ★ {draft.matched_driver_preview.rating_avg}
              </p>
            </div>
            <span className="rounded bg-auto-100 border border-auto-300 px-1.5 py-0.5 font-mono text-[10px] font-bold text-navy-900">
              {draft.matched_driver_preview.vehicle_reg_number}
            </span>
          </div>
        ) : (
          <p className="rounded-lg bg-amber-50 border border-amber-200 px-2 py-1 text-[10px] text-amber-800">
            No drivers online right now — booking will queue for next available auto.
          </p>
        )}

        {paidDone ? (
          <div className="flex items-center justify-center gap-1.5 rounded-xl bg-emerald-50 border border-emerald-200 py-2 text-[11px] font-bold text-emerald-700">
            <CheckCircle2 className="h-4 w-4" />
            Paid &amp; Ticket Generated Below
          </div>
        ) : cannotPayRole ? (
          <div className="space-y-1.5">
            <Link to="/login" onClick={onClose} className="btn-secondary w-full py-1.5 text-[11px]">
              Switch to Passenger Account
            </Link>
          </div>
        ) : !payOpen ? (
          <button
            type="button"
            onClick={() => setPayOpen(true)}
            className="btn-amber w-full py-2 text-xs font-extrabold"
          >
            <CreditCard className="h-3.5 w-3.5" />
            Pay {formatINR(fare.total_fare, 0)} Online &amp; Get Ticket
          </button>
        ) : (
          <div className="rounded-xl border border-auto-300 bg-amber-50/50 p-2.5 space-y-2">
            <p className="text-[10px] font-bold uppercase tracking-wide text-navy-900">
              Choose Payment Method (Simulated Demo)
            </p>
            <div className="grid grid-cols-4 gap-1">
              {PAYMENT_METHODS.map((m) => {
                const Icon = m.icon;
                const active = method === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMethod(m.id)}
                    className={`flex flex-col items-center gap-0.5 rounded-lg border py-1.5 text-[10px] font-bold transition ${
                      active
                        ? 'border-navy-900 bg-navy-900 text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {m.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[10px] text-slate-600">
              {rzpEnabled
                ? 'Razorpay Test Mode — HMAC-SHA256 verified server-side.'
                : <>Simulated hackathon payment gateway — <strong>no real money charged</strong>.</>}
            </p>
            {payer.authenticated && payer.can_pay ? (
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setPayOpen(false)}
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => executePayment(false)}
                  disabled={paying}
                  className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-[11px] font-extrabold text-white hover:bg-emerald-700 transition disabled:opacity-60"
                >
                  {paying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                  {rzpEnabled
                    ? `Pay ${formatINR(fare.total_fare, 0)} (Razorpay Test Mode)`
                    : `Confirm Pay ${formatINR(fare.total_fare, 2)}`}
                </button>
              </div>
            ) : (
              <div className="space-y-1.5">
                <Link
                  to="/login"
                  onClick={onClose}
                  className="w-full inline-flex items-center justify-center gap-1 rounded-xl bg-navy-900 px-3 py-2 text-[11px] font-bold text-white hover:bg-navy-800 transition"
                >
                  Sign In as Passenger
                </Link>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPayOpen(false)}
                    className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-[10px] font-semibold text-slate-600"
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={() => executePayment(true)}
                    disabled={paying}
                    className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-600 px-2.5 py-1.5 text-[10px] font-extrabold text-white hover:bg-emerald-700 transition disabled:opacity-60"
                  >
                    {paying ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3" />}
                    Demo Passenger Login &amp; Pay
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* New Turbo Cards: Knowledge Guide, Admin Users, Admin Settings              */
/* -------------------------------------------------------------------------- */

function KnowledgeCard({ card, onClose }) {
  return (
    <div className="mt-2.5 overflow-hidden rounded-2xl border border-navy-200 bg-white shadow-sm">
      <div className="flex items-center justify-between bg-navy-900 px-3 py-2 text-white">
        <span className="text-[11px] font-bold flex items-center gap-1.5">
          <BookOpen className="h-3.5 w-3.5 text-auto-400" />
          {card.title || 'NammaAuto Guide'}
        </span>
        {card.topic && (
          <span className="rounded bg-white/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-auto-300">
            {humanizeLabel(card.topic)}
          </span>
        )}
      </div>
      <div className="p-3 space-y-2 text-[11px]">
        {card.summary && <p className="text-slate-700 leading-relaxed">{card.summary}</p>}
        {Array.isArray(card.points) && card.points.length > 0 && (
          <ul className="space-y-1 rounded-xl bg-slate-50 border border-slate-200 p-2.5">
            {card.points.map((pt, idx) => (
              <li key={idx} className="flex items-start gap-1.5 text-[11px] text-slate-700">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-auto-500" />
                <span>{pt}</span>
              </li>
            ))}
          </ul>
        )}
        {Array.isArray(card.links) && card.links.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {card.links.map((lk) => (
              <Link
                key={`${lk.to}-${lk.label}`}
                to={lk.to}
                onClick={onClose}
                className="inline-flex items-center gap-1 rounded-lg border border-navy-200 bg-navy-50 px-2 py-1 text-[10px] font-bold text-navy-900 hover:bg-navy-100 transition"
              >
                {lk.label}
                <ExternalLink className="h-2.5 w-2.5" />
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function AdminUsersCard({ card }) {
  const toast = useToast();
  const initialUsers = card.users || card.items || [];
  const [activeMap, setActiveMap] = useState(() =>
    Object.fromEntries(initialUsers.map((u) => [u.id, Boolean(u.is_active)]))
  );
  const [busyId, setBusyId] = useState(null);

  const toggleUser = async (u) => {
    const nextVal = !activeMap[u.id];
    setBusyId(u.id);
    try {
      await api.patch(`/api/admin/users/${u.id}`, { is_active: nextVal });
      setActiveMap((prev) => ({ ...prev, [u.id]: nextVal }));
      toast.success(`${u.full_name} is now ${nextVal ? 'ACTIVE' : 'DEACTIVATED'}.`);
    } catch (err) {
      toast.error(err.message || 'Could not update user status.');
    } finally {
      setBusyId(null);
    }
  };

  if (initialUsers.length === 0) {
    return (
      <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-600">
        No users returned.
      </div>
    );
  }

  return (
    <div className="mt-2.5 space-y-1.5 max-h-56 overflow-y-auto">
      <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-500">
        <Users className="h-3.5 w-3.5 text-navy-700" />
        System Users ({initialUsers.length})
      </div>
      {initialUsers.map((u) => {
        const isAct = activeMap[u.id];
        return (
          <div
            key={u.id}
            className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2 text-[11px] shadow-sm"
          >
            <div className="min-w-0">
              <p className="font-bold text-slate-900 truncate">
                {u.full_name}{' '}
                <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-navy-800">
                  {u.role}
                </span>
              </p>
              <p className="font-mono text-[10px] text-slate-500 truncate">{u.email}</p>
            </div>
            <button
              type="button"
              onClick={() => toggleUser(u)}
              disabled={busyId === u.id}
              className={`shrink-0 rounded-lg px-2 py-1 text-[10px] font-bold transition disabled:opacity-50 ${
                isAct
                  ? 'border border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                  : 'bg-emerald-600 text-white hover:bg-emerald-700'
              }`}
            >
              {busyId === u.id ? '...' : isAct ? 'Deactivate' : 'Activate'}
            </button>
          </div>
        );
      })}
    </div>
  );
}

function AdminSettingsCard({ card }) {
  const toast = useToast();
  const initialSettings = card.settings || card.items || [];
  const [values, setValues] = useState(() =>
    Object.fromEntries(initialSettings.map((s) => [s.key, String(s.value ?? '')]))
  );
  const [savingKey, setSavingKey] = useState(null);

  const saveSetting = async (key) => {
    setSavingKey(key);
    try {
      await api.patch('/api/admin/settings', { settings: { [key]: values[key] } });
      toast.success(`Saved setting: ${humanizeLabel(key)}`);
    } catch (err) {
      toast.error(err.message || 'Could not save setting.');
    } finally {
      setSavingKey(null);
    }
  };

  if (initialSettings.length === 0) {
    return (
      <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-600">
        No configurable system settings found.
      </div>
    );
  }

  return (
    <div className="mt-2.5 space-y-1.5">
      <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-slate-500">
        <Sliders className="h-3.5 w-3.5 text-navy-700" />
        System Settings
      </div>
      {initialSettings.map((s) => (
        <div
          key={s.key}
          className="rounded-xl border border-slate-200 bg-white p-2 text-[11px] space-y-1 shadow-sm"
        >
          <p className="font-bold text-slate-900">{humanizeLabel(s.key)}</p>
          {s.description && <p className="text-[10px] text-slate-500">{s.description}</p>}
          <div className="flex gap-1.5">
            <input
              value={values[s.key] ?? ''}
              onChange={(e) => setValues((p) => ({ ...p, [s.key]: e.target.value }))}
              className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-mono"
            />
            <button
              type="button"
              onClick={() => saveSetting(s.key)}
              disabled={savingKey === s.key}
              className="inline-flex items-center gap-1 rounded-lg bg-navy-900 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-navy-800 disabled:opacity-50"
            >
              {savingKey === s.key ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
              Save
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Existing Inline Action Card Executors                                      */
/* -------------------------------------------------------------------------- */

function FareRuleCard({ rule, onBookClick }) {
  return (
    <div className="mt-2.5 overflow-hidden rounded-2xl border border-navy-200 bg-white shadow-sm">
      <div className="flex items-center justify-between bg-navy-900 px-3 py-2 text-white">
        <span className="text-[11px] font-bold flex items-center gap-1.5">
          <IndianRupee className="h-3.5 w-3.5 text-auto-400" />
          {rule.label || 'Standardized Fare Tariff'}
        </span>
        <span className="rounded bg-emerald-500/90 px-1.5 py-0.5 text-[10px] font-bold text-white">
          v{rule.version}
        </span>
      </div>
      <div className="p-3 space-y-2 text-[11px]">
        <div className="grid grid-cols-2 gap-1.5">
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-2">
            <span className="text-[10px] text-slate-500 block">Minimum Fare</span>
            <span className="text-sm font-black text-navy-900">{formatINR(rule.minimum_fare)}</span>
            <span className="text-[9px] text-slate-500 block">First {rule.base_distance_km} km</span>
          </div>
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-2">
            <span className="text-[10px] text-slate-500 block">Extra Per Km</span>
            <span className="text-sm font-black text-navy-900">{formatINR(rule.per_km_rate)}</span>
            <span className="text-[9px] text-slate-500 block">After base km</span>
          </div>
          <div className="rounded-lg bg-amber-50 border border-amber-200 p-2">
            <span className="text-[10px] text-amber-800 block">Night Surcharge</span>
            <span className="font-bold text-amber-900">+{rule.night_surcharge_pct}%</span>
            <span className="text-[9px] text-amber-700 block">
              {rule.night_start_hour}:00–{rule.night_end_hour}:00
            </span>
          </div>
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-2">
            <span className="text-[10px] text-slate-500 block">Fees</span>
            <span className="font-bold text-slate-800 block">Prepaid: {formatINR(rule.prepaid_fee)}</span>
            <span className="text-[9px] text-slate-500 block">Wait: {formatINR(rule.waiting_per_min, 1)}/m • Bag: {formatINR(rule.luggage_fee)}</span>
          </div>
          <div className="rounded-lg bg-red-50 border border-red-200 p-2">
            <span className="text-[10px] text-red-800 block">Max Distance</span>
            <span className="text-sm font-black text-red-900">{rule.max_distance_km ?? 10} km</span>
            <span className="text-[9px] text-red-700 block">Single-trip limit</span>
          </div>
          <div className="rounded-lg bg-red-50 border border-red-200 p-2">
            <span className="text-[10px] text-red-800 block">Fine &gt;{rule.max_distance_km ?? 10} km</span>
            <span className="text-sm font-black text-red-900">{formatINR(rule.over_distance_fine_amount ?? 500)}</span>
            <span className="text-[9px] text-red-700 block">Auto-flagged penalty</span>
          </div>
        </div>
        <button type="button" onClick={onBookClick} className="btn-amber w-full py-1.5 text-[11px] font-bold">
          <Navigation className="h-3.5 w-3.5" />
          Book a Ride with This Tariff
        </button>
      </div>
    </div>
  );
}

function GrievanceDraftCard({ draft, user, onClose }) {
  const toast = useToast();
  const [description, setDescription] = useState(draft.description || '');
  const [category, setCategory] = useState(draft.category || 'overcharging');
  const [chargedAmount, setChargedAmount] = useState(draft.charged_amount ?? '');
  const [vehicleReg, setVehicleReg] = useState(draft.vehicle_reg_number || '');
  const [reporterName, setReporterName] = useState(user?.full_name || '');
  const [reporterPhone, setReporterPhone] = useState(user?.phone || '');
  const [submitting, setSubmitting] = useState(false);
  const [submittedRef, setSubmittedRef] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!description.trim()) {
      toast.warning('Please enter complaint details.');
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        description: description.trim(),
        category,
        vehicle_reg_number: vehicleReg.trim() || undefined,
        driver_code: draft.driver_code || undefined,
        charged_amount: chargedAmount !== '' ? Number(chargedAmount) : undefined,
        reporter_name: reporterName.trim() || undefined,
        reporter_phone: reporterPhone.trim() || undefined,
        trip_ref: draft.trip_ref || undefined,
        trip_id: draft.trip_id || undefined,
      };
      const res = await api.post('/api/grievances', payload);
      const ref = res?.complaint_ref || res?.grievance?.complaint_ref || 'SUBMITTED';
      setSubmittedRef(ref);
      toast.success(`Complaint lodged: ${ref}`);
    } catch (err) {
      toast.error(err.message || 'Could not submit complaint.');
    } finally {
      setSubmitting(false);
    }
  };

  if (submittedRef) {
    return (
      <div className="mt-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-xs space-y-1.5">
        <div className="flex items-center gap-1.5 font-extrabold text-emerald-900">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          Complaint Registered!
        </div>
        <p className="text-emerald-800">
          Tracking ID: <strong className="font-mono">{submittedRef}</strong>
        </p>
        <Link
          to="/grievances"
          onClick={onClose}
          className="inline-flex items-center gap-1 text-[11px] font-bold text-navy-900 hover:underline"
        >
          Track in Grievance Portal <ExternalLink className="h-3 w-3" />
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="mt-2.5 overflow-hidden rounded-2xl border border-amber-300 bg-white shadow-sm">
      <div className="flex items-center justify-between bg-amber-500 px-3 py-1.5 text-navy-950">
        <span className="text-[11px] font-extrabold flex items-center gap-1">
          <AlertTriangle className="h-3.5 w-3.5" />
          AI-Assisted Complaint Draft
        </span>
        {draft.confidence !== undefined && (
          <span className="rounded bg-white/70 px-1.5 py-0.5 text-[9px] font-bold">
            {Math.round(Number(draft.confidence) * 100)}% • {String(draft.severity || 'medium').toUpperCase()}
          </span>
        )}
      </div>
      <div className="p-2.5 space-y-2 text-[11px]">
        <div className="grid grid-cols-2 gap-1.5">
          <div>
            <label className="text-[9px] font-bold uppercase text-slate-500 block mb-0.5">Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold"
            >
              {Object.entries(GRIEVANCE_CATEGORY_LABELS).map(([k, lbl]) => (
                <option key={k} value={k}>{lbl}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[9px] font-bold uppercase text-slate-500 block mb-0.5">Charged ₹ (opt)</label>
            <input
              type="number"
              min="0"
              value={chargedAmount}
              onChange={(e) => setChargedAmount(e.target.value)}
              placeholder="e.g. 500"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px]"
            />
          </div>
        </div>
        <div>
          <label className="text-[9px] font-bold uppercase text-slate-500 block mb-0.5">Auto Reg. No. (opt)</label>
          <input
            value={vehicleReg}
            onChange={(e) => setVehicleReg(e.target.value.toUpperCase())}
            placeholder="KA-14-A-4821"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px]"
          />
        </div>
        {!user && (
          <div className="grid grid-cols-2 gap-1.5">
            <input
              value={reporterName}
              onChange={(e) => setReporterName(e.target.value)}
              placeholder="Your name (opt)"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px]"
            />
            <input
              value={reporterPhone}
              onChange={(e) => setReporterPhone(e.target.value)}
              placeholder="Phone (opt)"
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px]"
            />
          </div>
        )}
        <textarea
          rows={2}
          required
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px]"
          placeholder="Describe the incident..."
        />
        {draft.matched_keywords?.length > 0 && (
          <p className="text-[9px] text-amber-800">
            Matched: <strong>{draft.matched_keywords.join(', ')}</strong> • Officer reviews before enforcement.
          </p>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="btn-danger w-full py-1.5 text-[11px] font-bold"
        >
          {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Flag className="h-3.5 w-3.5" />}
          Submit Complaint Now
        </button>
      </div>
    </form>
  );
}

function TripActionCard({ card }) {
  const toast = useToast();
  const [reason, setReason] = useState('Cancelled via Turbo');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const handleCancel = async () => {
    setBusy(true);
    try {
      await api.post(`/api/trips/${card.trip_id}/cancel`, { reason: reason.trim() || 'Cancelled by user' });
      setDone(true);
      toast.success(`Trip ${card.trip_ref} cancelled.`);
    } catch (err) {
      toast.error(err.message || 'Could not cancel trip.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2.5 rounded-2xl border border-red-200 bg-white p-3 text-xs space-y-2 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="font-mono font-bold text-navy-900">{card.trip_ref}</span>
        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-800">
          {done ? 'CANCELLED' : humanizeLabel(card.status)}
        </span>
      </div>
      <p className="text-[11px] font-semibold text-slate-700">
        {card.pickup_name} → {card.drop_name}
      </p>
      {done ? (
        <div className="flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1.5 text-[11px] font-bold text-slate-700">
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
          Trip cancelled successfully.
        </div>
      ) : (
        <>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Reason (optional)"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px]"
          />
          <button
            type="button"
            onClick={handleCancel}
            disabled={busy}
            className="btn-danger w-full py-1.5 text-[11px] font-bold"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Ban className="h-3.5 w-3.5" />}
            Confirm Cancel Trip
          </button>
        </>
      )}
    </div>
  );
}

function FeedbackDraftCard({ draft }) {
  const toast = useToast();
  const [rating, setRating] = useState(Number(draft.rating) || 5);
  const [comment, setComment] = useState(draft.comment || '');
  const [overcharged, setOvercharged] = useState(Boolean(draft.overcharged_flag));
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const handleSubmit = async () => {
    setBusy(true);
    try {
      await api.post(`/api/trips/${draft.trip_id}/feedback`, {
        rating,
        comment: comment.trim(),
        overcharged_flag: overcharged,
      });
      setDone(true);
      toast.success(`Thanks! Rated ${rating}/5 stars.`);
    } catch (err) {
      toast.error(err.message || 'Could not submit feedback.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2.5 rounded-2xl border border-amber-200 bg-white p-3 text-xs space-y-2 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="font-bold text-navy-900">Rate Completed Trip</span>
        <span className="font-mono text-[10px] text-slate-500">{draft.trip_ref}</span>
      </div>
      {(draft.driver_name || draft.vehicle_reg_number) && (
        <p className="text-[11px] text-slate-600">
          {draft.driver_name} {draft.vehicle_reg_number ? `• ${draft.vehicle_reg_number}` : ''}
        </p>
      )}
      {done ? (
        <div className="flex items-center gap-1.5 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 py-2 text-[11px] font-bold text-emerald-800">
          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          Feedback submitted ({rating} ★)
        </div>
      ) : (
        <>
          <div className="flex items-center gap-1">
            {[1, 2, 3, 4, 5].map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setRating(s)}
                className="p-0.5 transition hover:scale-110"
                aria-label={`Rate ${s} stars`}
              >
                <Star
                  className={`h-5 w-5 ${
                    s <= rating ? 'fill-amber-400 text-amber-500' : 'text-slate-300'
                  }`}
                />
              </button>
            ))}
            <span className="ml-1.5 text-[11px] font-bold text-slate-700">{rating}/5</span>
          </div>
          <input
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Share a quick comment (optional)"
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px]"
          />
          <label className="flex items-center gap-1.5 text-[10px] text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={overcharged}
              onChange={(e) => setOvercharged(e.target.checked)}
              className="rounded border-slate-300"
            />
            Flag overcharging alert to Traffic Police
          </label>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={busy}
            className="btn-amber w-full py-1.5 text-[11px] font-bold"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Star className="h-3.5 w-3.5" />}
            Submit Rating
          </button>
        </>
      )}
    </div>
  );
}

function NotificationsCard({ card }) {
  const toast = useToast();
  const items = card.items || card.notifications || [];
  const [unread, setUnread] = useState(card.unread_count ?? items.filter((n) => !n.is_read).length);
  const [busy, setBusy] = useState(false);

  const markAll = async () => {
    setBusy(true);
    try {
      await api.post('/api/notifications/read-all');
      setUnread(0);
      toast.success('All notifications marked as read.');
    } catch (err) {
      toast.error(err.message || 'Failed to mark notifications read.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2.5 rounded-2xl border border-slate-200 bg-white p-2.5 text-[11px] space-y-2 shadow-sm">
      <div className="flex items-center justify-between">
        <span className="font-bold text-navy-900 flex items-center gap-1.5">
          <Bell className="h-3.5 w-3.5 text-auto-500" />
          Alerts ({unread} unread)
        </span>
        {unread > 0 && (
          <button
            type="button"
            onClick={markAll}
            disabled={busy}
            className="inline-flex items-center gap-1 rounded-lg bg-navy-50 px-2 py-0.5 text-[10px] font-bold text-navy-900 hover:bg-navy-100"
          >
            <CheckCheck className="h-3 w-3" />
            Mark all read
          </button>
        )}
      </div>
      {items.length === 0 ? (
        <p className="text-slate-500 text-[10px]">You are all caught up.</p>
      ) : (
        <ul className="space-y-1.5 max-h-40 overflow-y-auto">
          {items.slice(0, 5).map((n) => (
            <li key={n.id} className="rounded-lg border border-slate-100 bg-slate-50 p-1.5">
              <p className="font-bold text-slate-800">{n.title}</p>
              {n.message && <p className="text-[10px] text-slate-600 line-clamp-2">{n.message}</p>}
              {n.created_at && <p className="text-[9px] text-slate-400">{formatTimeAgo(n.created_at)}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function DriverToggleCard({ card }) {
  const { driver, setDriver } = useAuth();
  const toast = useToast();
  const [isOnline, setIsOnline] = useState(Boolean(card.current_online ?? driver?.is_online));
  const [busy, setBusy] = useState(false);
  const target = card.desired_online !== undefined ? Boolean(card.desired_online) : !isOnline;

  const toggle = async (nextState) => {
    setBusy(true);
    try {
      const res = await api.patch('/api/driver/availability', { is_online: nextState });
      setIsOnline(nextState);
      if (setDriver) {
        setDriver((prev) => ({ ...(prev || {}), ...(res?.driver || res || {}), is_online: nextState }));
      }
      toast.success(nextState ? 'You are now ONLINE for bookings.' : 'You are now OFFLINE.');
    } catch (err) {
      toast.error(err.message || 'Could not update availability.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2.5 rounded-2xl border border-slate-200 bg-white p-3 text-xs space-y-2 shadow-sm">
      <div className="flex items-center justify-between">
        <div>
          <p className="font-bold text-navy-900">Availability Control</p>
          <p className="text-[10px] text-slate-500 font-mono">{card.driver_code || driver?.driver_code || 'Driver'}</p>
        </div>
        <span
          className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
            isOnline ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'
          }`}
        >
          {isOnline ? 'ONLINE' : 'OFFLINE'}
        </span>
      </div>
      <div className="flex gap-1.5">
        <button
          type="button"
          onClick={() => toggle(true)}
          disabled={busy || isOnline}
          className={`flex-1 inline-flex items-center justify-center gap-1 rounded-xl py-1.5 text-[11px] font-bold transition disabled:opacity-50 ${
            target && !isOnline ? 'bg-emerald-600 text-white hover:bg-emerald-700' : 'border border-emerald-300 bg-emerald-50 text-emerald-800'
          }`}
        >
          <Power className="h-3.5 w-3.5" />
          Go Online
        </button>
        <button
          type="button"
          onClick={() => toggle(false)}
          disabled={busy || !isOnline}
          className={`flex-1 inline-flex items-center justify-center gap-1 rounded-xl py-1.5 text-[11px] font-bold transition disabled:opacity-50 ${
            !target && isOnline ? 'bg-red-600 text-white hover:bg-red-700' : 'border border-slate-300 bg-slate-50 text-slate-700'
          }`}
        >
          <Ban className="h-3.5 w-3.5" />
          Go Offline
        </button>
      </div>
    </div>
  );
}

function DriverTripsCard({ card }) {
  const toast = useToast();
  const initialTrips = card.trips || card.items || [];
  const [statuses, setStatuses] = useState(() =>
    Object.fromEntries(initialTrips.map((t) => [t.id, t.status]))
  );
  const [busyId, setBusyId] = useState(null);

  const act = async (tripId, action) => {
    setBusyId(`${tripId}-${action}`);
    try {
      const body =
        action === 'reject'
          ? { reason: 'Rejected via Turbo' }
          : action === 'complete'
          ? { notes: 'Completed via Turbo' }
          : undefined;
      await api.post(`/api/trips/${tripId}/${action}`, body);
      const nextStatus =
        action === 'accept' ? 'accepted' : action === 'start' ? 'in_progress' : action === 'complete' ? 'completed' : 'rejected';
      setStatuses((p) => ({ ...p, [tripId]: nextStatus }));
      toast.success(`Trip ${humanizeLabel(action)}ed!`);
    } catch (err) {
      toast.error(err.message || `Action failed: ${action}`);
    } finally {
      setBusyId(null);
    }
  };

  if (initialTrips.length === 0) {
    return (
      <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-600">
        No incoming or active trip requests right now.
      </div>
    );
  }

  return (
    <div className="mt-2.5 space-y-2">
      {initialTrips.map((t) => {
        const st = statuses[t.id] || t.status;
        return (
          <div key={t.id} className="rounded-xl border border-navy-200 bg-white p-2.5 text-[11px] space-y-1.5 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono font-bold text-navy-900">{t.trip_ref}</span>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-slate-700">
                {humanizeLabel(st)}
              </span>
            </div>
            <p className="font-semibold text-slate-800">{t.pickup_name} → {t.drop_name}</p>
            <p className="text-[10px] text-slate-500">Fare: {formatINR(t.final_fare ?? t.estimated_fare, 2)}</p>
            <div className="flex flex-wrap gap-1.5">
              {st === 'requested' && (
                <>
                  <button
                    type="button"
                    onClick={() => act(t.id, 'accept')}
                    disabled={busyId === `${t.id}-accept`}
                    className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 py-1 text-[10px] font-bold text-white hover:bg-emerald-700"
                  >
                    <CheckCircle2 className="h-3 w-3" /> Accept
                  </button>
                  <button
                    type="button"
                    onClick={() => act(t.id, 'reject')}
                    disabled={busyId === `${t.id}-reject`}
                    className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-red-200 bg-red-50 py-1 text-[10px] font-bold text-red-700 hover:bg-red-100"
                  >
                    <X className="h-3 w-3" /> Reject
                  </button>
                </>
              )}
              {(st === 'accepted' || st === 'arrived') && (
                <button
                  type="button"
                  onClick={() => act(t.id, 'start')}
                  disabled={busyId === `${t.id}-start`}
                  className="w-full inline-flex items-center justify-center gap-1 rounded-lg bg-navy-900 py-1 text-[10px] font-bold text-white hover:bg-navy-800"
                >
                  <Play className="h-3 w-3" /> Start Trip
                </button>
              )}
              {st === 'in_progress' && (
                <button
                  type="button"
                  onClick={() => act(t.id, 'complete')}
                  disabled={busyId === `${t.id}-complete`}
                  className="w-full inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 py-1 text-[10px] font-bold text-white hover:bg-emerald-700"
                >
                  <CheckCircle2 className="h-3 w-3" /> Complete Trip
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function DriverSummaryCard({ card, onClose }) {
  return (
    <div className="mt-2.5 overflow-hidden rounded-2xl border border-navy-200 bg-white shadow-sm text-[11px]">
      <div className="bg-navy-900 px-3 py-2 text-white flex items-center justify-between">
        <span className="font-bold">Driver Summary</span>
        <span className="font-mono text-[10px] text-auto-300">{card.driver_code || ''}</span>
      </div>
      <div className="p-3 space-y-2">
        <div className="grid grid-cols-3 gap-1.5 text-center">
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-1.5">
            <span className="text-[9px] text-slate-500 block">Earnings</span>
            <span className="font-black text-emerald-700">{formatINR(card.total_earnings ?? 0)}</span>
          </div>
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-1.5">
            <span className="text-[9px] text-slate-500 block">Trips</span>
            <span className="font-black text-navy-900">{card.completed_trips ?? 0}</span>
          </div>
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-1.5">
            <span className="text-[9px] text-slate-500 block">Rating</span>
            <span className="font-black text-amber-600">★ {Number(card.rating_avg || 0).toFixed(1)}</span>
          </div>
        </div>
        {(card.permit_expiry || card.permit_days_left !== undefined) && (
          <div className="flex items-center justify-between rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[10px]">
            <span className="font-semibold text-amber-900">Permit Expiry</span>
            <span className="font-bold text-amber-900">
              {formatDate(card.permit_expiry)}
              {card.permit_days_left !== undefined ? ` (${card.permit_days_left}d)` : ''}
            </span>
          </div>
        )}
        {(card.qr_image_url || card.qr_token) && (
          <div className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-2">
            <img
              src={card.qr_image_url || `/api/qr/${encodeURIComponent(card.qr_token)}.png`}
              alt="Driver QR"
              className="h-14 w-14 rounded border border-slate-200 bg-white p-0.5 shrink-0"
            />
            <div className="min-w-0">
              <p className="font-mono text-[10px] font-bold text-navy-900 truncate">{card.qr_token}</p>
              <Link
                to="/driver/qr"
                onClick={onClose}
                className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-navy-800 hover:underline"
              >
                Open Printable QR Card <ExternalLink className="h-2.5 w-2.5" />
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function DriverIssueDraftCard({ draft }) {
  const toast = useToast();
  const [issueType, setIssueType] = useState(draft.issue_type || 'stand_issue');
  const [description, setDescription] = useState(draft.description || '');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async () => {
    if (!description.trim()) {
      toast.warning('Please describe the operational issue.');
      return;
    }
    setBusy(true);
    try {
      await api.post('/api/driver/issues', { issue_type: issueType, description: description.trim() });
      setDone(true);
      toast.success('Operational issue reported to Traffic Police.');
    } catch (err) {
      toast.error(err.message || 'Could not report issue.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2.5 rounded-2xl border border-amber-200 bg-white p-2.5 text-[11px] space-y-2 shadow-sm">
      <p className="font-bold text-navy-900 flex items-center gap-1">
        <AlertTriangle className="h-3.5 w-3.5 text-auto-500" />
        Report Operational Issue
      </p>
      {done ? (
        <p className="rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-1.5 font-bold text-emerald-800">
          Sent to Shivamogga Traffic Police.
        </p>
      ) : (
        <>
          <select
            value={issueType}
            onChange={(e) => setIssueType(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px]"
          >
            <option value="stand">Auto Stand / Queue Issue</option>
            <option value="meter">Fare Meter / App Issue</option>
            <option value="vehicle">Vehicle Issue</option>
            <option value="other">Other</option>
          </select>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe the issue..."
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px]"
          />
          <button type="button" onClick={submit} disabled={busy} className="btn-primary w-full py-1.5 text-[11px]">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Send Issue Report'}
          </button>
        </>
      )}
    </div>
  );
}

function DriverRenewDraftCard({ draft }) {
  const toast = useToast();
  const [notes, setNotes] = useState(draft.notes || 'Requesting permit/licence renewal verification.');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      await api.post('/api/driver/renew-request', { notes: notes.trim() });
      setDone(true);
      toast.success('Renewal request sent to Traffic Police!');
    } catch (err) {
      toast.error(err.message || 'Could not submit renewal request.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2.5 rounded-2xl border border-sky-200 bg-white p-2.5 text-[11px] space-y-2 shadow-sm">
      <p className="font-bold text-navy-900 flex items-center gap-1">
        <RefreshCw className="h-3.5 w-3.5 text-sky-600" />
        Permit / Registration Renewal Request
      </p>
      {done ? (
        <p className="rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-1.5 font-bold text-emerald-800">
          Renewal request submitted!
        </p>
      ) : (
        <>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px]"
          />
          <button type="button" onClick={submit} disabled={busy} className="btn-primary w-full py-1.5 text-[11px]">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Request Renewal'}
          </button>
        </>
      )}
    </div>
  );
}

function PoliceKpiCard({ card }) {
  const kpis = [
    { label: 'Drivers', value: card.total_drivers ?? card.drivers_total ?? 0, sub: `${card.active_drivers ?? 0} active` },
    { label: 'Online', value: card.online_drivers ?? 0, sub: `${card.pending_drivers ?? card.pending_approvals ?? 0} pending` },
    { label: 'Trips', value: card.total_trips ?? card.bookings_total ?? 0, sub: `${card.completed_trips ?? 0} done` },
    { label: 'Revenue', value: formatINR(card.total_revenue ?? card.total_fare ?? 0), sub: 'Prepaid' },
    { label: 'Complaints', value: card.pending_complaints ?? card.open_complaints ?? 0, sub: 'Open' },
    {
      label: 'Alerts',
      value:
        (card.expiring_alerts_count ?? card.expiring_permits_count ?? card.expiring_permits ?? 0) +
        (card.repeat_offenders_count ?? card.repeat_offenders ?? 0),
      sub: 'Exp + Rep',
    },
  ];

  return (
    <div className="mt-2.5 grid grid-cols-3 gap-1.5">
      {kpis.map((k) => (
        <div key={k.label} className="rounded-xl border border-slate-200 bg-slate-50 p-2 text-center">
          <p className="text-[9px] font-bold uppercase text-slate-500">{k.label}</p>
          <p className="text-sm font-black text-navy-900 tabular-nums">{k.value}</p>
          <p className="text-[9px] text-slate-500">{k.sub}</p>
        </div>
      ))}
    </div>
  );
}

function PoliceDriversCard({ card }) {
  const toast = useToast();
  const list = card.drivers || card.items || [];
  const [statuses, setStatuses] = useState(() =>
    Object.fromEntries(list.map((d) => [d.id, d.registration_status || d.status]))
  );
  const [busyId, setBusyId] = useState(null);

  const setDriverStatus = async (driverId, nextStatus) => {
    setBusyId(`${driverId}-${nextStatus}`);
    try {
      await api.post(`/api/police/drivers/${driverId}/status`, {
        status: nextStatus,
        notes: `Status set to ${nextStatus} via Turbo`,
      });
      setStatuses((p) => ({ ...p, [driverId]: nextStatus }));
      toast.success(`Driver marked ${nextStatus.toUpperCase()}.`);
    } catch (err) {
      toast.error(err.message || 'Status update failed.');
    } finally {
      setBusyId(null);
    }
  };

  if (list.length === 0) {
    return (
      <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-600">
        No matching driver applications found.
      </div>
    );
  }

  return (
    <div className="mt-2.5 space-y-2">
      {list.map((d) => {
        const st = statuses[d.id] || d.registration_status || d.status;
        return (
          <div key={d.id} className="rounded-xl border border-navy-200 bg-white p-2.5 text-[11px] space-y-1.5 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="font-bold text-slate-900 truncate">{d.full_name || d.name}</p>
                <p className="font-mono text-[10px] text-slate-500">
                  {d.driver_code} • {d.vehicle_reg_number || 'No Vehicle'}
                </p>
              </div>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-bold uppercase text-slate-700 shrink-0">
                {st}
              </span>
            </div>
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => setDriverStatus(d.id, 'active')}
                disabled={busyId === `${d.id}-active` || st === 'active'}
                className="flex-1 inline-flex items-center justify-center gap-0.5 rounded-lg bg-emerald-600 py-1 text-[10px] font-bold text-white hover:bg-emerald-700 disabled:opacity-40"
              >
                <ThumbsUp className="h-3 w-3" /> Approve
              </button>
              <button
                type="button"
                onClick={() => setDriverStatus(d.id, 'suspended')}
                disabled={busyId === `${d.id}-suspended` || st === 'suspended'}
                className="flex-1 inline-flex items-center justify-center gap-0.5 rounded-lg bg-red-600 py-1 text-[10px] font-bold text-white hover:bg-red-700 disabled:opacity-40"
              >
                <Ban className="h-3 w-3" /> Suspend
              </button>
              <button
                type="button"
                onClick={() => setDriverStatus(d.id, 'rejected')}
                disabled={busyId === `${d.id}-rejected` || st === 'rejected'}
                className="flex-1 inline-flex items-center justify-center gap-0.5 rounded-lg border border-slate-300 bg-slate-50 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
              >
                <ThumbsDown className="h-3 w-3" /> Reject
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function PoliceAlertsCard({ card }) {
  const expiring = card.expiring_permits || [];
  const offenders = card.repeat_offenders || [];
  return (
    <div className="mt-2.5 space-y-2 text-[11px]">
      <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-2.5 space-y-1">
        <p className="font-bold text-amber-900 flex items-center gap-1">
          <Clock className="h-3.5 w-3.5" /> Expiring Permits ({expiring.length})
        </p>
        {expiring.length === 0 ? (
          <p className="text-[10px] text-amber-800">None expiring within 30 days.</p>
        ) : (
          expiring.slice(0, 4).map((p, idx) => (
            <p key={idx} className="text-[10px] text-amber-900">
              • <strong>{p.vehicle_reg_number || p.driver_name}</strong> — {formatDate(p.permit_expiry || p.valid_until)}
              {p.days_left !== undefined ? ` (${p.days_left}d)` : ''}
            </p>
          ))
        )}
      </div>
      <div className="rounded-xl border border-red-200 bg-red-50/70 p-2.5 space-y-1">
        <p className="font-bold text-red-900 flex items-center gap-1">
          <AlertOctagon className="h-3.5 w-3.5" /> Repeat Offenders ({offenders.length})
        </p>
        {offenders.length === 0 ? (
          <p className="text-[10px] text-red-800">No repeat-complaint drivers flagged.</p>
        ) : (
          offenders.slice(0, 4).map((o, idx) => (
            <p key={idx} className="text-[10px] text-red-900">
              • <strong>{o.driver_name || o.full_name}</strong> ({o.vehicle_reg_number || o.driver_code}) —{' '}
              <strong>{o.complaint_count}</strong> complaints
            </p>
          ))
        )}
      </div>
    </div>
  );
}

function PoliceGrievancesCard({ card }) {
  const toast = useToast();
  const list = card.grievances || card.items || [];
  const [statuses, setStatuses] = useState(() =>
    Object.fromEntries(list.map((g) => [g.id, g.status]))
  );
  const [busyId, setBusyId] = useState(null);

  const updateStatus = async (id, nextStatus) => {
    setBusyId(`${id}-${nextStatus}`);
    try {
      await api.patch(`/api/grievances/${id}`, {
        status: nextStatus,
        officer_notes: `Updated to ${nextStatus} via Turbo`,
        resolution_summary: nextStatus === 'resolved' ? 'Resolved by Traffic Police officer via Turbo.' : undefined,
      });
      setStatuses((p) => ({ ...p, [id]: nextStatus }));
      toast.success(`Complaint ${humanizeLabel(nextStatus)}.`);
    } catch (err) {
      toast.error(err.message || 'Could not update grievance.');
    } finally {
      setBusyId(null);
    }
  };

  if (list.length === 0) {
    return (
      <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-600">
        No open grievances pending review.
      </div>
    );
  }

  return (
    <div className="mt-2.5 space-y-2">
      {list.slice(0, 5).map((g) => {
        const st = statuses[g.id] || g.status;
        return (
          <div key={g.id} className="rounded-xl border border-slate-200 bg-white p-2.5 text-[11px] space-y-1.5 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono font-bold text-navy-900">{g.complaint_ref}</span>
              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-800">
                {humanizeLabel(st)}
              </span>
            </div>
            <p className="text-[10px] font-semibold text-slate-700 line-clamp-2">{g.description}</p>
            {st !== 'resolved' && st !== 'dismissed' && (
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => updateStatus(g.id, 'acknowledged')}
                  disabled={busyId === `${g.id}-acknowledged` || st === 'acknowledged'}
                  className="flex-1 rounded-lg border border-sky-300 bg-sky-50 py-1 text-[10px] font-bold text-sky-800 hover:bg-sky-100 disabled:opacity-40"
                >
                  Acknowledge
                </button>
                <button
                  type="button"
                  onClick={() => updateStatus(g.id, 'resolved')}
                  disabled={busyId === `${g.id}-resolved`}
                  className="flex-1 rounded-lg bg-emerald-600 py-1 text-[10px] font-bold text-white hover:bg-emerald-700 disabled:opacity-40"
                >
                  Resolve
                </button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function ExportsCard({ card }) {
  const toast = useToast();
  const [downloading, setDownloading] = useState(null);
  const exportsList = card?.exports || card?.items || DEFAULT_EXPORTS;

  const runDownload = async (exp) => {
    const targetUrl = exp.path || exp.url;
    const key = targetUrl || exp.filename;
    setDownloading(key);
    try {
      await api.download(targetUrl, exp.filename);
      toast.success(`Downloaded ${exp.filename}`);
    } catch (err) {
      toast.error(err.message || 'Download failed.');
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="mt-2.5 grid grid-cols-2 gap-1.5">
      {exportsList.map((exp, idx) => {
        const targetUrl = exp.path || exp.url;
        const key = targetUrl || exp.filename || idx;
        const isPdf =
          exp.kind === 'pdf' ||
          String(exp.format || '').toUpperCase() === 'PDF' ||
          String(targetUrl || '').includes('.pdf');
        return (
          <button
            key={key}
            type="button"
            onClick={() => runDownload(exp)}
            disabled={downloading === key}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-[10px] font-bold transition disabled:opacity-50 ${
              isPdf
                ? 'border-navy-900 bg-navy-900 text-white hover:bg-navy-800 col-span-2 justify-center'
                : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-navy-300 hover:bg-white'
            }`}
          >
            {downloading === key ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
            ) : isPdf ? (
              <FileText className="h-3.5 w-3.5 text-auto-400 shrink-0" />
            ) : (
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            )}
            <span className="truncate">{exp.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function AuditLogsCard({ card }) {
  const logs = card.logs || card.items || [];
  if (logs.length === 0) {
    return (
      <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-[11px] text-slate-600">
        No audit entries recorded yet.
      </div>
    );
  }
  return (
    <ul className="mt-2.5 space-y-1.5 max-h-48 overflow-y-auto">
      {logs.slice(0, 6).map((l, idx) => (
        <li key={l.id || idx} className="rounded-xl border border-slate-200 bg-slate-50 p-2 text-[10px]">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-navy-900 inline-flex items-center gap-1">
              <History className="h-3 w-3 text-slate-500" />
              {humanizeLabel(l.action)}
            </span>
            <span className="text-slate-400 shrink-0">{formatTimeAgo(l.created_at)}</span>
          </div>
          <p className="text-slate-600 mt-0.5 truncate">
            {l.actor_name || l.actor_role || 'System'} • {l.entity_type || ''} {l.entity_id || ''}
          </p>
        </li>
      ))}
    </ul>
  );
}

/* -------------------------------------------------------------------------- */
/* Main Turbo Write-and-Speak Auto-Rickshaw AI Copilot                        */
/* -------------------------------------------------------------------------- */

export default function TurboBot() {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const role = user?.role || 'guest';

  const [open, setOpen] = useState(false);
  const [paymentConfig, setPaymentConfig] = useState({ razorpay_enabled: false, mode: 'simulated_demo' });
  const paymentConfigLoadedRef = useRef(false);

  useEffect(() => {
    if (!open || paymentConfigLoadedRef.current) return;
    paymentConfigLoadedRef.current = true;
    api
      .get('/api/payments/config')
      .then((cfg) => {
        if (cfg && typeof cfg.razorpay_enabled === 'boolean') setPaymentConfig(cfg);
      })
      .catch(() => {});
  }, [open]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [voiceError, setVoiceError] = useState('');
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [messages, setMessages] = useState(() => [buildWelcomeMessage(role)]);
  const [bubbleIndex, setBubbleIndex] = useState(0);

  const bubblePrompts = useMemo(() => getBubblePrompts(role), [role]);

  useEffect(() => {
    setBubbleIndex(0);
  }, [role]);

  useEffect(() => {
    if (open) return undefined;
    const id = setInterval(() => {
      setBubbleIndex((i) => (i + 1) % bubblePrompts.length);
    }, 4200);
    return () => clearInterval(id);
  }, [open, bubblePrompts.length]);

  // Free-move drag state (Single click = open/close menu, Double-click & hold = move anywhere)
  const [botPos, setBotPos] = useState(() => {
    try {
      const saved = localStorage.getItem('turbo_bot_pos');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Number.isFinite(parsed?.x) && Number.isFinite(parsed?.y)) {
          return { x: parsed.x, y: parsed.y };
        }
      }
    } catch {
      // ignore storage errors
    }
    return null; // null = default bottom-right anchor
  });
  const [isDragging, setIsDragging] = useState(false);

  const endRef = useRef(null);
  const inputRef = useRef(null);
  const recognitionRef = useRef(null);
  const sendMessageRef = useRef(null);
  const launcherRef = useRef(null);
  const lastPointerDownRef = useRef(0);
  const singleClickTimerRef = useRef(null);
  const suppressNextClickRef = useRef(false);
  const dragStateRef = useRef(null);

  const clampPos = useCallback((x, y, size = 64) => {
    const pad = 12;
    const maxX = Math.max(pad, window.innerWidth - size - pad);
    const maxY = Math.max(pad, window.innerHeight - size - pad);
    return {
      x: Math.round(Math.min(maxX, Math.max(pad, x))),
      y: Math.round(Math.min(maxY, Math.max(pad, y))),
    };
  }, []);

  // Re-clamp position on window resize so Turbo never drifts off-screen
  useEffect(() => {
    const onResize = () => {
      setBotPos((prev) => (prev ? clampPos(prev.x, prev.y) : null));
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      if (singleClickTimerRef.current) clearTimeout(singleClickTimerRef.current);
    };
  }, [clampPos]);

  const handleLauncherPointerDown = (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const now = Date.now();
    const delta = now - lastPointerDownRef.current;
    lastPointerDownRef.current = now;

    // Double-click / double-tap & hold (within 380ms) activates Free Move Mode
    if (delta > 0 && delta <= 380) {
      if (singleClickTimerRef.current) {
        clearTimeout(singleClickTimerRef.current);
        singleClickTimerRef.current = null;
      }
      const rect = launcherRef.current?.getBoundingClientRect();
      const size = rect?.width || 64;
      const originX = rect ? rect.left : window.innerWidth - size - 16;
      const originY = rect ? rect.top : window.innerHeight - size - 16;

      dragStateRef.current = {
        pointerId: e.pointerId,
        offsetX: e.clientX - originX,
        offsetY: e.clientY - originY,
        size,
        moved: false,
      };
      setIsDragging(true);
      setBotPos(clampPos(originX, originY, size));
      suppressNextClickRef.current = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      e.preventDefault();
    }
  };

  const handleLauncherPointerMove = (e) => {
    const ds = dragStateRef.current;
    if (!ds || ds.pointerId !== e.pointerId) return;
    const next = clampPos(e.clientX - ds.offsetX, e.clientY - ds.offsetY, ds.size);
    ds.moved = true;
    setBotPos(next);
  };

  const handleLauncherPointerUp = (e) => {
    const ds = dragStateRef.current;
    if (!ds || ds.pointerId !== e.pointerId) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    dragStateRef.current = null;
    setIsDragging(false);
    setBotPos((latest) => {
      if (latest) {
        try {
          localStorage.setItem('turbo_bot_pos', JSON.stringify(latest));
        } catch {
          // ignore
        }
      }
      return latest;
    });
    // Reset double-click timer so a fresh tap after moving behaves like a normal single click
    lastPointerDownRef.current = 0;
    setTimeout(() => {
      suppressNextClickRef.current = false;
    }, 80);
  };

  const handleLauncherClick = () => {
    if (suppressNextClickRef.current || isDragging) {
      suppressNextClickRef.current = false;
      return;
    }
    if (singleClickTimerRef.current) clearTimeout(singleClickTimerRef.current);
    // Short delay ensures the 1st tap of a double-click-and-hold doesn't flash the menu open
    singleClickTimerRef.current = setTimeout(() => {
      singleClickTimerRef.current = null;
      setOpen((v) => !v);
    }, 220);
  };

  const handleResetPosition = () => {
    setBotPos(null);
    try {
      localStorage.removeItem('turbo_bot_pos');
    } catch {
      // ignore
    }
    toast.info('Turbo moved back to bottom-right corner');
  };

  const SpeechRecognitionCtor = useMemo(() => {
    if (typeof window === 'undefined') return null;
    return window.SpeechRecognition || window.webkitSpeechRecognition || null;
  }, []);

  const ttsSupported = useMemo(() => {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }, []);

  const roleChips = useMemo(() => getRoleChips(role, location.pathname), [role, location.pathname]);

  useEffect(() => {
    if (open) {
      setTimeout(() => {
        endRef.current?.scrollIntoView({ behavior: 'smooth' });
        inputRef.current?.focus();
      }, 60);
    } else if (ttsSupported) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }, [open, messages.length, ttsSupported]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      try {
        window.speechSynthesis?.cancel();
      } catch {
        // ignore
      }
    };
  }, []);

  const speakReply = (text) => {
    if (!ttsEnabled || !ttsSupported || !text) return;
    try {
      window.speechSynthesis.cancel();
      const summary = summarizeForSpeech(text);
      if (!summary) return;
      const utt = new SpeechSynthesisUtterance(summary);
      utt.lang = 'en-IN';
      utt.rate = 1.02;
      window.speechSynthesis.speak(utt);
    } catch {
      // ignore speech errors
    }
  };

  const stopListening = () => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    setListening(false);
    setInterimText('');
  };

  const startListening = () => {
    if (!SpeechRecognitionCtor) {
      toast.info('Voice input is not supported in this browser. Try Chrome or Edge!');
      return;
    }
    setVoiceError('');
    try {
      const rec = new SpeechRecognitionCtor();
      rec.lang = 'en-IN';
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      rec.continuous = false;

      let finalTranscript = '';

      rec.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const res = event.results[i];
          const text = res?.[0]?.transcript || '';
          if (res.isFinal) {
            finalTranscript += ` ${text}`;
          } else {
            interim += ` ${text}`;
          }
        }
        const live = `${finalTranscript} ${interim}`.trim();
        setInterimText(live);
        if (finalTranscript.trim()) {
          const toSend = finalTranscript.trim();
          finalTranscript = '';
          setInput('');
          setInterimText('');
          try {
            rec.stop();
          } catch {
            // ignore
          }
          setListening(false);
          setTimeout(() => {
            sendMessageRef.current?.(toSend);
          }, 150);
        }
      };

      rec.onerror = (evt) => {
        setListening(false);
        setInterimText('');
        if (evt?.error === 'not-allowed' || evt?.error === 'service-not-allowed') {
          const msg = 'Microphone permission blocked. Allow mic access in browser settings or type below.';
          setVoiceError(msg);
          toast.warning(msg);
        } else if (evt?.error !== 'aborted' && evt?.error !== 'no-speech') {
          setVoiceError('Could not hear clearly — tap mic and try again.');
        }
      };

      rec.onend = () => {
        setListening(false);
        setInterimText('');
      };

      recognitionRef.current = rec;
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
      setVoiceError('Could not start microphone. You can type your request below.');
    }
  };

  const toggleVoice = () => {
    if (listening) {
      stopListening();
    } else {
      startListening();
    }
  };

  const sendMessage = async (textOverride) => {
    const text = (textOverride !== undefined ? textOverride : input).trim();
    if (!text || sending) return;

    setVoiceError('');
    const userMsg = { id: `u-${Date.now()}`, sender: 'user', reply: text };
    setMessages((prev) => [...prev, userMsg]);
    if (textOverride === undefined) setInput('');
    setSending(true);

    try {
      const res = await api.post('/api/bot/message', { message: text });
      setMessages((prev) => [
        ...prev,
        {
          id: `b-${Date.now()}`,
          sender: 'bot',
          ...res,
        },
      ]);
      speakReply(res?.reply);

      const navTarget = typeof res?.navigate_to === 'string' ? res.navigate_to : res?.navigate_to?.path;
      if (navTarget && (res?.intent === 'navigate' || res?.auto_navigate)) {
        setTimeout(() => {
          navigate(navTarget);
        }, 450);
      }
    } catch (err) {
      const fallbackText = `Sorry, I couldn't reach the server (${err.message}). Please try again.`;
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          sender: 'bot',
          reply: fallbackText,
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  useEffect(() => {
    sendMessageRef.current = sendMessage;
  });

  const handlePaySuccess = (ticket) => {
    const reply = `Payment confirmed (simulated **${String(ticket.payment_method).toUpperCase()}**) — your **Digital Prepaid Ticket** is ready! Show this QR ticket or scan the auto's QR before boarding.`;
    setMessages((prev) => [
      ...prev,
      {
        id: `t-${Date.now()}`,
        sender: 'bot',
        intent: 'ticket_issued',
        reply,
        ticket_card: ticket,
        links: [
          { label: 'View in My Trips', to: '/trips' },
          { label: 'Report an Issue', to: '/grievances' },
        ],
        quick_actions: [
          { label: 'Show My Tickets', message: 'Show my recent tickets' },
          { label: 'Book Another Auto', message: 'Book an auto from Railway Station to McGann Hospital' },
        ],
      },
    ]);
    speakReply(reply);
  };

  const handleDownloadPdf = async (tripId, tripRef) => {
    try {
      await api.download(`/api/trips/${tripId}/receipt.pdf`, `ticket_${tripRef}.pdf`);
      toast.success(`Downloaded ticket_${tripRef}.pdf`);
    } catch (err) {
      toast.error(err.message || 'Sign in to download your PDF ticket.');
    }
  };

  const handleReset = () => {
    stopListening();
    if (ttsSupported) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    setMessages([buildWelcomeMessage(role)]);
    setInput('');
    setVoiceError('');
  };

  // Smart viewport-safe panel anchor relative to Turbo's current position
  const vh = typeof window !== 'undefined' ? window.innerHeight : 900;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const openAbove = botPos ? botPos.y > vh / 2 : true;
  const alignLeft = botPos ? botPos.x < vw / 2 : false;
  const panelStyle = botPos
    ? {
        position: 'fixed',
        top: openAbove
          ? Math.max(12, botPos.y - Math.min(640, vh - 96) - 12)
          : Math.min(vh - Math.min(640, vh - 96) - 12, botPos.y + 72),
        left: alignLeft
          ? Math.max(12, Math.min(vw - Math.min(420, vw - 24) - 12, botPos.x))
          : Math.max(12, Math.min(vw - Math.min(420, vw - 24) - 12, botPos.x + 64 - Math.min(420, vw - 24))),
      }
    : undefined;

  return (
    <div
      className={`fixed z-50 no-print ${botPos ? '' : 'bottom-4 right-4'}`}
      style={botPos ? { left: botPos.x, top: botPos.y } : undefined}
    >
      {/* Chat Panel */}
      {open && (
        <div
          className={`turbo-panel-in turbo-panel-glow glass-surface flex h-[min(640px,calc(100vh-96px))] w-[min(420px,calc(100vw-24px))] flex-col overflow-hidden rounded-3xl border border-white/80 ${
            botPos ? '' : 'absolute bottom-[calc(100%+12px)] right-0'
          }`}
          style={panelStyle}
          role="dialog"
          aria-label="Turbo Auto-Rickshaw AI Copilot"
        >
          {/* Header */}
          <div className="flex items-center justify-between bg-navy-900 px-4 py-3 text-white">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="relative flex h-10 w-12 shrink-0 items-center justify-center rounded-2xl bg-auto-500/20 border border-auto-400/40 px-1 shadow-inner">
                <TurboAutoIcon className="h-7 w-10" thinking={sending} idle={!sending} />
                <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-navy-900 bg-emerald-400" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="text-sm font-black tracking-tight truncate">Turbo</p>
                  <span className="rounded-full bg-white/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-auto-300">
                    {user ? ROLE_LABELS[user.role] || user.role : 'Guide'}
                  </span>
                </div>
                <p className="text-[10px] text-slate-300 truncate">
                  {sending
                    ? 'Revving live APIs...'
                    : listening
                    ? 'Listening to your voice...'
                    : 'Write or Speak • Auto AI Copilot'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {ttsSupported && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !ttsEnabled;
                    setTtsEnabled(next);
                    if (!next) {
                      try {
                        window.speechSynthesis.cancel();
                      } catch {
                        // ignore
                      }
                    }
                    toast.info(next ? 'Turbo voice replies ON' : 'Turbo voice replies muted');
                  }}
                  className={`rounded-lg p-1.5 transition ${
                    ttsEnabled
                      ? 'bg-auto-500 text-navy-950'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                  title={ttsEnabled ? 'Mute voice replies' : 'Speak replies aloud'}
                  aria-label={ttsEnabled ? 'Mute voice replies' : 'Speak replies aloud'}
                >
                  {ttsEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                </button>
              )}
              {botPos && (
                <button
                  type="button"
                  onClick={handleResetPosition}
                  className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition"
                  title="Snap Turbo back to bottom-right"
                  aria-label="Reset Turbo position"
                >
                  <MapPin className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={handleReset}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition"
                title="Start new conversation"
                aria-label="Start new conversation"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  stopListening();
                  setOpen(false);
                }}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition"
                aria-label="Close Turbo"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto bg-slate-50 p-3.5 space-y-3">
            {messages.map((msg) => {
              const isUser = msg.sender === 'user';
              const navTarget = typeof msg.navigate_to === 'string' ? msg.navigate_to : msg.navigate_to?.path;
              const navLabel = typeof msg.navigate_to === 'object' ? msg.navigate_to?.label : null;

              return (
                <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[94%] rounded-2xl px-3 py-2.5 shadow-sm ${
                      isUser
                        ? 'bg-navy-900 text-white rounded-br-md'
                        : 'bg-white border border-slate-200 text-slate-800 rounded-bl-md'
                    }`}
                  >
                    <RichText text={msg.reply} />

                    {/* Prominent Tap-to-Speak CTA on Welcome Message */}
                    {msg.isWelcome && SpeechRecognitionCtor && (
                      <button
                        type="button"
                        onClick={toggleVoice}
                        className="mt-2.5 w-full inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-extrabold text-emerald-900 hover:bg-emerald-100 transition"
                      >
                        <span className="relative flex h-5 w-5 items-center justify-center rounded-full bg-emerald-600 text-white">
                          <Mic className="h-3 w-3" />
                          {listening && (
                            <span className="turbo-ring-pulse absolute inset-0 rounded-full border-2 border-emerald-500" />
                          )}
                        </span>
                        {listening ? 'Listening... tap to stop' : 'Tap to Speak Your Task'}
                      </button>
                    )}

                    {/* Auto-navigation pill */}
                    {navTarget && (
                      <div className="mt-2">
                        <Link
                          to={navTarget}
                          onClick={() => setOpen(false)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-navy-900 px-3 py-1.5 text-[11px] font-bold text-auto-300 hover:bg-navy-800 transition"
                        >
                          {navLabel || `Open ${navTarget}`}
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      </div>
                    )}

                    {/* Turbo Knowledge Card */}
                    {msg.knowledge_card && (
                      <KnowledgeCard card={msg.knowledge_card} onClose={() => setOpen(false)} />
                    )}

                    {/* 1. Fare Rule Card */}
                    {msg.fare_rule_card && (
                      <FareRuleCard
                        rule={msg.fare_rule_card}
                        onBookClick={() => sendMessage('Book an auto from City Bus Stand to JNNCE College')}
                      />
                    )}

                    {/* Booking Draft + Online Payment Card */}
                    {msg.booking_draft && (
                      <BookingDraftCard
                        draft={msg.booking_draft}
                        user={user}
                        paymentConfig={paymentConfig}
                        onPaySuccess={handlePaySuccess}
                        onClose={() => setOpen(false)}
                      />
                    )}

                    {/* Issued Prepaid Digital Ticket */}
                    {msg.ticket_card && (
                      <TicketCard
                        ticket={msg.ticket_card}
                        onClose={() => setOpen(false)}
                        onDownloadPdf={handleDownloadPdf}
                      />
                    )}

                    {/* 2. Grievance Draft Form */}
                    {msg.grievance_draft && (
                      <GrievanceDraftCard
                        draft={msg.grievance_draft}
                        user={user}
                        onClose={() => setOpen(false)}
                      />
                    )}

                    {/* 3. Trip Cancel Action Card */}
                    {msg.trip_action_card && <TripActionCard card={msg.trip_action_card} />}

                    {/* 4. Feedback / Rating Draft Card */}
                    {msg.feedback_draft && <FeedbackDraftCard draft={msg.feedback_draft} />}

                    {/* 5. Notifications Card */}
                    {msg.notifications_card && <NotificationsCard card={msg.notifications_card} />}

                    {/* 6. Driver Availability Toggle */}
                    {msg.driver_toggle_card && <DriverToggleCard card={msg.driver_toggle_card} />}

                    {/* 7. Driver Trips Queue */}
                    {msg.driver_trips_card && <DriverTripsCard card={msg.driver_trips_card} />}

                    {/* 8. Driver Earnings & Permit Summary */}
                    {msg.driver_summary_card && (
                      <DriverSummaryCard card={msg.driver_summary_card} onClose={() => setOpen(false)} />
                    )}

                    {/* 9. Driver Issue & Renewal Drafts */}
                    {msg.driver_issue_draft && <DriverIssueDraftCard draft={msg.driver_issue_draft} />}
                    {msg.driver_renew_draft && <DriverRenewDraftCard draft={msg.driver_renew_draft} />}

                    {/* 10. Police KPIs */}
                    {msg.police_kpi_card && <PoliceKpiCard card={msg.police_kpi_card} />}

                    {/* 11. Police Pending Drivers */}
                    {msg.police_drivers_card && <PoliceDriversCard card={msg.police_drivers_card} />}

                    {/* 12. Police Alerts (Expiring + Repeat) */}
                    {msg.police_alerts_card && <PoliceAlertsCard card={msg.police_alerts_card} />}

                    {/* 13. Police Grievances Queue */}
                    {msg.police_grievances_card && <PoliceGrievancesCard card={msg.police_grievances_card} />}

                    {/* 14. Police PDF/CSV Exports */}
                    {msg.exports_card && <ExportsCard card={msg.exports_card} />}

                    {/* 15. Audit Logs */}
                    {msg.audit_logs_card && <AuditLogsCard card={msg.audit_logs_card} />}

                    {/* 16. Admin Users Card */}
                    {msg.admin_users_card && <AdminUsersCard card={msg.admin_users_card} />}

                    {/* 17. Admin Settings Card */}
                    {msg.admin_settings_card && <AdminSettingsCard card={msg.admin_settings_card} />}

                    {/* Passenger My Complaints List */}
                    {msg.grievances_list && msg.grievances_list.length > 0 && (
                      <div className="mt-2.5 space-y-1.5">
                        {msg.grievances_list.map((g) => (
                          <div
                            key={g.id || g.complaint_ref}
                            className="rounded-xl border border-slate-200 bg-slate-50 p-2 text-[11px] space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono font-bold text-navy-900">{g.complaint_ref}</span>
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-800">
                                {humanizeLabel(g.status)}
                              </span>
                            </div>
                            <p className="text-[10px] font-semibold text-slate-700 line-clamp-2">{g.description}</p>
                            {g.resolution_summary && (
                              <p className="text-[10px] text-emerald-700 font-semibold">
                                Resolution: {g.resolution_summary}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* QR / Auto Verification Card */}
                    {msg.verification_card && (
                      <div
                        className={`mt-2 rounded-xl border p-2.5 text-xs ${
                          msg.verification_card.verification_badge === 'ACTIVE'
                            ? 'border-emerald-200 bg-emerald-50'
                            : 'border-red-200 bg-red-50'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          {msg.verification_card.verification_badge === 'ACTIVE' ? (
                            <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                          ) : (
                            <ShieldAlert className="h-4 w-4 text-red-600 shrink-0" />
                          )}
                          <span className="font-extrabold text-slate-900">
                            {msg.verification_card.verification_badge}
                          </span>
                          {msg.verification_card.vehicle_reg_number && (
                            <span className="ml-auto rounded bg-auto-100 border border-auto-300 px-1.5 py-0.5 font-mono text-[10px] font-bold text-navy-900">
                              {msg.verification_card.vehicle_reg_number}
                            </span>
                          )}
                        </div>
                        {msg.verification_card.full_name && (
                          <div className="mt-2 flex items-center gap-2.5">
                            <img
                              src={msg.verification_card.photo_url}
                              alt={msg.verification_card.full_name}
                              className="h-10 w-10 rounded-lg border border-white object-cover shadow-sm"
                            />
                            <div className="text-[11px]">
                              <p className="font-bold text-slate-900">{msg.verification_card.full_name}</p>
                              <p className="text-slate-600">
                                Permit: {msg.verification_card.permit_expiry || 'N/A'} • {msg.verification_card.masked_phone}
                              </p>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Stands List */}
                    {msg.stands_list && (
                      <div className="mt-2 space-y-1.5">
                        {msg.stands_list.map((st) => (
                          <div
                            key={st.id}
                            className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px]"
                          >
                            <div className="min-w-0">
                              <p className="font-bold text-slate-800 truncate flex items-center gap-1">
                                <MapPin className="h-3 w-3 text-auto-500 shrink-0" />
                                {st.name}
                              </p>
                              <p className="text-[10px] text-slate-500 truncate">{st.area} • {st.operating_hours}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => sendMessage(`Book from ${st.name} to JNNCE College`)}
                              className="shrink-0 rounded-lg bg-emerald-100 px-2 py-1 text-[10px] font-bold text-emerald-800 hover:bg-emerald-200"
                            >
                              {st.available_autos} online
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Recent Trips / Tickets List */}
                    {msg.trips_list && (
                      <div className="mt-2 space-y-1.5">
                        {msg.trips_list.map((t) => (
                          <div
                            key={t.id}
                            className="rounded-xl border border-slate-200 bg-slate-50 p-2 text-[11px] space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono font-bold text-navy-900">
                                {t.ticket_code || t.trip_ref}
                              </span>
                              <span className="rounded bg-white border border-slate-200 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-700">
                                {t.payment_status === 'paid' ? 'PAID' : humanizeLabel(t.status)}
                              </span>
                            </div>
                            <p className="text-slate-700 font-medium truncate">
                              {t.pickup_name} → {t.drop_name}
                            </p>
                            <div className="flex items-center justify-between text-[10px] text-slate-500">
                              <span>{formatINR(t.final_fare, 2)} • {formatDateTime(t.requested_at)}</span>
                              <button
                                type="button"
                                onClick={() => handleDownloadPdf(t.id, t.trip_ref)}
                                className="inline-flex items-center gap-0.5 font-bold text-navy-900 hover:underline"
                              >
                                <Download className="h-3 w-3" /> PDF
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Single Grievance Track Card */}
                    {msg.grievance_card && (
                      <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-[11px] space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-bold text-navy-900">{msg.grievance_card.complaint_ref}</span>
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 uppercase">
                            {humanizeLabel(msg.grievance_card.status)}
                          </span>
                        </div>
                        <p className="text-slate-700">{msg.grievance_card.description}</p>
                        {msg.grievance_card.resolution_summary && (
                          <p className="text-emerald-700 font-semibold">
                            Resolution: {msg.grievance_card.resolution_summary}
                          </p>
                        )}
                      </div>
                    )}

                    {/* AI Grievance Triage (only if no interactive draft form already shown) */}
                    {msg.ai_triage && !msg.grievance_draft && (
                      <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50 p-2 text-[10px] text-amber-900 space-y-1">
                        <div className="flex items-center gap-1 font-bold">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          {humanizeLabel(msg.ai_triage.category)} • {Math.round(msg.ai_triage.confidence * 100)}% confidence
                        </div>
                        <p className="text-amber-800">{msg.ai_triage.note}</p>
                      </div>
                    )}

                    {/* Navigation Links */}
                    {msg.links && msg.links.length > 0 && !msg.knowledge_card && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {msg.links.map((lk) => (
                          <Link
                            key={`${lk.to}-${lk.label}`}
                            to={lk.to}
                            onClick={() => setOpen(false)}
                            className="inline-flex items-center gap-1 rounded-lg border border-navy-200 bg-navy-50 px-2 py-1 text-[10px] font-bold text-navy-900 hover:bg-navy-100 transition"
                          >
                            {lk.label}
                            <ExternalLink className="h-2.5 w-2.5" />
                          </Link>
                        ))}
                      </div>
                    )}

                    {/* Per-message Quick Action Pills */}
                    {msg.quick_actions && msg.quick_actions.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {msg.quick_actions.map((qa) => (
                          <button
                            key={qa.label}
                            type="button"
                            onClick={() => sendMessage(qa.message)}
                            disabled={sending}
                            className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-semibold text-navy-900 hover:border-auto-400 hover:bg-amber-50 transition disabled:opacity-50"
                          >
                            {qa.label}
                            <ArrowRight className="h-2.5 w-2.5 text-auto-600" />
                          </button>
                        ))}
                      </div>
                    )}

                    {(msg.powered_by === 'gemini' || msg.engine_note) && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {msg.powered_by === 'gemini' && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[9px] font-bold text-indigo-700">
                            <Sparkles className="h-2.5 w-2.5" />
                            Gemini AI
                          </span>
                        )}
                        {msg.engine_note && (
                          <p className="text-[9px] text-slate-400 leading-tight">{msg.engine_note}</p>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}

            {sending && (
              <div className="flex justify-start">
                <div className="inline-flex items-center gap-2 rounded-2xl border border-amber-200 bg-white px-3 py-2 text-xs text-navy-900 font-semibold shadow-sm">
                  <TurboAutoIcon className="h-5 w-8" thinking glow />
                  Turbo is revving live data...
                </div>
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Live Voice Listening Bar */}
          {listening && (
            <div className="flex items-center gap-2.5 border-t border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-950">
              <AudioWaveform />
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-bold">Listening… speak your task</p>
                {interimText && (
                  <p className="truncate text-[11px] italic text-emerald-800">&ldquo;{interimText}&rdquo;</p>
                )}
              </div>
              <button
                type="button"
                onClick={stopListening}
                className="rounded-lg bg-emerald-600 px-2 py-1 text-[10px] font-bold text-white hover:bg-emerald-700"
              >
                Stop
              </button>
            </div>
          )}

          {voiceError && !listening && (
            <div className="border-t border-amber-200 bg-amber-50 px-3 py-1.5 text-[10px] font-medium text-amber-900">
              {voiceError}
            </div>
          )}

          {/* Sticky Role- & Page-Aware Quick Chips */}
          <div className="flex gap-1.5 overflow-x-auto border-t border-slate-200 bg-white px-2.5 py-2">
            {roleChips.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={() => sendMessage(chip.message)}
                disabled={sending}
                className="shrink-0 rounded-full border border-slate-200/90 bg-gradient-to-b from-white to-slate-50 px-2.5 py-1 text-[10px] font-semibold text-navy-900 shadow-[0_1.5px_0_rgba(148,163,184,0.35)] hover:border-auto-400 hover:-translate-y-0.5 hover:from-amber-50 hover:to-amber-100/60 active:translate-y-0.5 transition whitespace-nowrap disabled:opacity-50"
              >
                {chip.label}
              </button>
            ))}
          </div>

          {/* Input Bar (Write + Prominent Speak Mic Button) */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="flex items-center gap-2 border-t border-slate-100 bg-white p-2.5"
          >
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                role === 'driver'
                  ? 'Write or speak: go online, requests...'
                  : role === 'admin'
                  ? 'Write or speak: manage users, settings...'
                  : role === 'police'
                  ? 'Write or speak: stats, pending drivers...'
                  : 'Write or speak: Book Bus Stand to KU...'
              }
              className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-navy-900 focus:bg-white focus:outline-none"
            />
            {SpeechRecognitionCtor && (
              <button
                type="button"
                onClick={toggleVoice}
                className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
                  listening
                    ? 'border-emerald-500 bg-emerald-600 text-white shadow-md'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                }`}
                aria-label={listening ? 'Stop voice input' : 'Speak your task'}
                title={listening ? 'Listening... tap to stop' : 'Speak your task (auto-sends)'}
              >
                {listening && (
                  <span className="turbo-ring-pulse absolute inset-0 rounded-xl border-2 border-emerald-500" />
                )}
                {listening ? <MicOff className="h-4 w-4 relative z-10" /> : <Mic className="h-4 w-4 relative z-10" />}
              </button>
            )}
            <button
              type="submit"
              disabled={!input.trim() || sending}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-auto-400 hover:bg-navy-800 transition disabled:opacity-40"
              aria-label="Send message"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      )}

      {/* Floating Turbo Icon-Only 3D Launcher with Ambient Aurora Lighting */}
      <div className="group relative flex h-[60px] w-[60px] sm:h-[64px] sm:w-[64px] items-center justify-center">
        {/* Rotating Speech Bubble on Turbo's head */}
        {!open && !isDragging && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label="Open Turbo chat"
            className={`turbo-bubble-float absolute z-20 whitespace-nowrap rounded-2xl border border-amber-300/90 bg-white px-3.5 py-1.5 text-[11px] font-extrabold text-navy-900 shadow-[0_10px_24px_-6px_rgba(9,26,43,0.38),0_0_0_1px_rgba(255,255,255,0.9)] transition hover:scale-105 hover:border-amber-400 cursor-pointer ${
              botPos && botPos.y < 78 ? 'top-[calc(100%+13px)]' : 'bottom-[calc(100%+13px)]'
            } ${alignLeft ? 'left-0' : 'right-0'}`}
          >
            <span key={`${role}-${bubbleIndex}`} className="turbo-bubble-pop inline-flex items-center gap-1.5">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
              {bubblePrompts[bubbleIndex % bubblePrompts.length]}
            </span>
            {/* Speech bubble pointer tail */}
            <span
              aria-hidden="true"
              className={`absolute h-2.5 w-2.5 rotate-45 bg-white ${
                botPos && botPos.y < 78
                  ? '-top-[5.5px] border-l border-t border-amber-300/90'
                  : '-bottom-[5.5px] border-r border-b border-amber-300/90'
              } ${alignLeft ? 'left-6' : 'right-6'}`}
            />
          </button>
        )}

        {/* Soft breathing ambient light bloom behind Turbo */}
        <span
          aria-hidden="true"
          className={`turbo-ambient-glow pointer-events-none absolute -inset-5 rounded-full transition-opacity duration-300 ${
            isDragging || listening || sending ? 'opacity-100 scale-110' : 'opacity-85 group-hover:opacity-100'
          }`}
        />
        {/* Rotating AI conic aurora light ring */}
        <span
          aria-hidden="true"
          className={`turbo-aurora-ring pointer-events-none absolute -inset-[3.5px] rounded-full opacity-95 shadow-[0_0_22px_rgba(245,158,11,0.55),0_0_32px_rgba(56,189,248,0.42)] transition-all duration-200 ${
            isDragging || listening || sending ? 'turbo-aurora-ring-fast -inset-[4.5px]' : 'group-hover:-inset-[4.5px]'
          }`}
        />
        <button
          ref={launcherRef}
          type="button"
          onClick={handleLauncherClick}
          onPointerDown={handleLauncherPointerDown}
          onPointerMove={handleLauncherPointerMove}
          onPointerUp={handleLauncherPointerUp}
          onPointerCancel={handleLauncherPointerUp}
          className={`relative z-10 flex h-full w-full select-none touch-none items-center justify-center rounded-full text-white transition-all duration-150 ${
            isDragging
              ? 'cursor-grabbing scale-110 shadow-2xl'
              : 'cursor-pointer hover:-translate-y-0.5 hover:scale-105 active:translate-y-0.5'
          }`}
          style={{
            background:
              'radial-gradient(circle at 30% 25%, #2a639c 0%, #0f2942 58%, #071422 100%)',
            boxShadow: isDragging
              ? 'inset 0 2px 3px rgba(255,255,255,0.5), 0 0 24px rgba(245,158,11,0.65), 0 24px 44px -8px rgba(9,26,43,0.75)'
              : 'inset 0 2px 2px rgba(255,255,255,0.38), inset 0 -3px 6px rgba(0,0,0,0.45), 0 4px 0 #071422, 0 14px 28px -8px rgba(9,26,43,0.62)',
          }}
          aria-label={open ? 'Close Turbo AI Copilot' : 'Open Turbo — Write or Speak (Double-click & hold to move)'}
          title="Click to open Turbo • Double-click & hold to move anywhere"
        >
          {/* Subtle floating hint pill while dragging */}
          {isDragging && (
            <span className="pointer-events-none fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] whitespace-nowrap rounded-full border border-auto-400/60 bg-navy-900/95 px-4 py-1.5 text-xs font-bold text-auto-300 shadow-xl backdrop-blur">
              Moving Turbo — release anywhere to drop
            </span>
          )}

          {/* Subtle hover-only tooltip floating left/right depending on edge */}
          {!open && !isDragging && (
            <span
              className={`pointer-events-none absolute top-1/2 -translate-y-1/2 whitespace-nowrap rounded-xl border border-white/15 bg-navy-900/95 px-3 py-1.5 text-[11px] font-bold text-white opacity-0 shadow-xl backdrop-blur transition-all duration-200 group-hover:translate-x-0 group-hover:opacity-100 ${
                alignLeft
                  ? 'left-[calc(100%+16px)] -translate-x-1'
                  : 'right-[calc(100%+16px)] translate-x-1'
              }`}
            >
              Click: Open • Double-click &amp; hold: Move
            </span>
          )}

          {open ? (
            <X className="h-6 w-6 text-auto-400" />
          ) : (
            <TurboAutoIcon className="h-8 w-11" idle glow />
          )}

          {!open && (
            <span className="absolute right-0.5 top-0.5 flex h-3.5 w-3.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-3.5 w-3.5 rounded-full border-2 border-navy-950 bg-emerald-400" />
            </span>
          )}
        </button>
      </div>
    </div>
  );
}
