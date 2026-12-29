import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Bot,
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
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import { formatINR, formatDateTime, humanizeLabel, ROLE_LABELS } from '../lib/format';

const PAYMENT_METHODS = [
  { id: 'upi', label: 'UPI', icon: Smartphone },
  { id: 'card', label: 'Card', icon: CreditCard },
  { id: 'netbanking', label: 'NetBank', icon: Building2 },
  { id: 'wallet', label: 'Wallet', icon: Wallet },
];

const INITIAL_WELCOME = {
  id: 'welcome',
  sender: 'bot',
  intent: 'greeting',
  reply:
    'Namaskara! I am **NammaBot**, your Shivamogga Prepaid Auto assistant.\n\nJust tell me your **starting place and destination** (e.g., *"Book from City Bus Stand to Kuvempu University"*). I will calculate the official fare, match an authorized auto, guide online payment, and **generate your prepaid ticket & QR pass** right here!',
  quick_actions: [
    { label: 'Book Bus Stand → Kuvempu Univ.', message: 'Book an auto from City Bus Stand to Kuvempu University' },
    { label: 'Fare: Railway → McGann', message: 'What is the fare from Railway Station to McGann Hospital?' },
    { label: 'Verify KA-14-A-4821', message: 'Verify NMA-DRV-4821-ACT' },
    { label: 'Prepaid Auto Stands', message: 'Show authorized auto stands' },
  ],
  engine_note: 'Rule-based assistant calling real backend APIs. Payment step is simulated for demo.',
};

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
    <div className="mt-2.5 overflow-hidden rounded-2xl border border-emerald-200 bg-white shadow-sm">
      <div className="flex items-center justify-between bg-emerald-600 px-3 py-2 text-white">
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

        <p className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
          Simulated demo payment — no real money charged.
        </p>
      </div>
    </div>
  );
}

function BookingDraftCard({ draft, user, onPaySuccess, onClose }) {
  const { login } = useAuth();
  const toast = useToast();
  const [payOpen, setPayOpen] = useState(false);
  const [method, setMethod] = useState('upi');
  const [paying, setPaying] = useState(false);
  const [paidDone, setPaidDone] = useState(false);

  const fare = draft.fare || {};
  const isDriverOnly = user && user.role === 'driver';

  const executePayment = async (loginAsDemo = false) => {
    setPaying(true);
    try {
      if (loginAsDemo) {
        await login('passenger@shivamogga.demo', 'Demo@1234');
      }
      const res = await api.post('/api/bot/pay-and-ticket', {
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
        payment_method: method,
        notes: 'Booked & paid via NammaBot Assistant',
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
        ) : isDriverOnly ? (
          <div className="space-y-1.5">
            <p className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5">
              You are logged in as a <strong>Driver</strong>. Switch to a Passenger account to pay &amp; book a ride.
            </p>
            <Link to="/login" onClick={onClose} className="btn-secondary w-full py-1.5 text-[11px]">
              Switch Account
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
              Simulated hackathon payment gateway — <strong>no real money charged</strong>.
            </p>
            {user ? (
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
                  Confirm Pay {formatINR(fare.total_fare, 2)}
                </button>
              </div>
            ) : (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => executePayment(true)}
                  disabled={paying}
                  className="w-full inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-[11px] font-extrabold text-white hover:bg-emerald-700 transition disabled:opacity-60"
                >
                  {paying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                  Demo Passenger Login &amp; Pay {formatINR(fare.total_fare, 0)}
                </button>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setPayOpen(false)}
                    className="flex-1 rounded-xl border border-slate-200 bg-white py-1.5 text-[10px] font-semibold text-slate-600"
                  >
                    Cancel
                  </button>
                  <Link
                    to="/login"
                    onClick={onClose}
                    className="flex-1 inline-flex items-center justify-center rounded-xl border border-navy-200 bg-white py-1.5 text-[10px] font-bold text-navy-900"
                  >
                    Sign In Instead
                  </Link>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function NammaBot() {
  const { user } = useAuth();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState([INITIAL_WELCOME]);
  const endRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setTimeout(() => {
        endRef.current?.scrollIntoView({ behavior: 'smooth' });
        inputRef.current?.focus();
      }, 60);
    }
  }, [open, messages.length]);

  const sendMessage = async (textOverride) => {
    const text = (textOverride !== undefined ? textOverride : input).trim();
    if (!text || sending) return;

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
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          sender: 'bot',
          reply: `Sorry, I couldn't reach the server (${err.message}). Please try again.`,
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handlePaySuccess = (ticket) => {
    setMessages((prev) => [
      ...prev,
      {
        id: `t-${Date.now()}`,
        sender: 'bot',
        intent: 'ticket_issued',
        reply: `Payment confirmed (simulated **${String(ticket.payment_method).toUpperCase()}**) — your **Digital Prepaid Ticket** is ready! Show this QR ticket or scan the auto's QR before boarding.`,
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
    setMessages([INITIAL_WELCOME]);
    setInput('');
  };

  return (
    <div className="fixed bottom-4 right-4 z-50 flex flex-col items-end no-print">
      {/* Chat Panel */}
      {open && (
        <div
          className="mb-3 flex h-[min(600px,calc(100vh-110px))] w-[min(400px,calc(100vw-32px))] flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl"
          role="dialog"
          aria-label="NammaBot Assistant"
        >
          {/* Header */}
          <div className="flex items-center justify-between bg-navy-900 px-4 py-3 text-white">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-auto-500 text-navy-950 shadow">
                <Bot className="h-5 w-5" />
                <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-navy-900 bg-emerald-400" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="text-sm font-extrabold truncate">NammaBot</p>
                  <span className="rounded-full bg-white/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-auto-300">
                    {user ? ROLE_LABELS[user.role] || user.role : 'Guide'}
                  </span>
                </div>
                <p className="text-[10px] text-slate-300 truncate">
                  Book • Pay Online • Get Prepaid Ticket
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleReset}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition"
                title="Start new conversation"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition"
                aria-label="Close NammaBot"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto bg-slate-50 p-3.5 space-y-3">
            {messages.map((msg) => {
              const isUser = msg.sender === 'user';
              return (
                <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[92%] rounded-2xl px-3 py-2.5 shadow-sm ${
                      isUser
                        ? 'bg-navy-900 text-white rounded-br-md'
                        : 'bg-white border border-slate-200 text-slate-800 rounded-bl-md'
                    }`}
                  >
                    <RichText text={msg.reply} />

                    {/* Booking Draft + Online Payment Card */}
                    {msg.booking_draft && (
                      <BookingDraftCard
                        draft={msg.booking_draft}
                        user={user}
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
                              onClick={() => sendMessage(`Book from ${st.name} to Kuvempu University`)}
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

                    {/* Grievance Card */}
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

                    {/* AI Grievance Triage */}
                    {msg.ai_triage && (
                      <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50 p-2 text-[10px] text-amber-900 space-y-1">
                        <div className="flex items-center gap-1 font-bold">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          {humanizeLabel(msg.ai_triage.category)} • {Math.round(msg.ai_triage.confidence * 100)}% confidence
                        </div>
                        <p className="text-amber-800">{msg.ai_triage.note}</p>
                      </div>
                    )}

                    {/* Navigation Links */}
                    {msg.links && msg.links.length > 0 && (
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

                    {/* Quick Action Pills */}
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

                    {msg.engine_note && (
                      <p className="mt-2 text-[9px] text-slate-400 leading-tight">{msg.engine_note}</p>
                    )}
                  </div>
                </div>
              );
            })}

            {sending && (
              <div className="flex justify-start">
                <div className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-500 shadow-sm">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-auto-500" />
                  Checking live stands &amp; fares...
                </div>
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Input Bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="flex items-center gap-2 border-t border-slate-200 bg-white p-2.5"
          >
            <input
              ref={inputRef}
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="e.g. Book from Bus Stand to Kuvempu Univ..."
              className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-navy-900 focus:bg-white focus:outline-none"
            />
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

      {/* Floating Launcher Button */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="group relative flex items-center gap-2 rounded-full bg-navy-900 pl-3.5 pr-4 py-3 text-white shadow-xl ring-2 ring-auto-400/70 hover:bg-navy-800 hover:scale-[1.03] active:scale-[0.98] transition"
        aria-label={open ? 'Close NammaBot Assistant' : 'Open NammaBot AI Assistant'}
      >
        <span className="relative flex h-7 w-7 items-center justify-center rounded-full bg-auto-500 text-navy-950">
          {open ? <X className="h-4 w-4" /> : <Bot className="h-4 w-4" />}
          {!open && (
            <span className="absolute -right-0.5 -top-0.5 flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
            </span>
          )}
        </span>
        <div className="text-left leading-tight">
          <p className="text-xs font-extrabold flex items-center gap-1">
            NammaBot
            <Sparkles className="h-3 w-3 text-auto-400" />
          </p>
          <p className="text-[10px] text-slate-300">{open ? 'Tap to hide' : 'Book & Pay'}</p>
        </div>
      </button>
    </div>
  );
}
