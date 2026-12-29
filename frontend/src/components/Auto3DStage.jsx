/**
 * Auto3DStage — Lightweight pure-CSS + SVG 3D perspective auto-rickshaw miniature scene.
 * Props:
 * - compact?: boolean (smaller footprint for cards/badges, default false)
 * - className?: string
 */
import React from 'react';
import { ShieldCheck, QrCode } from 'lucide-react';
import { cn } from '../lib/format';

export default function Auto3DStage({ compact = false, className }) {
  return (
    <div
      className={cn(
        'relative select-none overflow-hidden',
        compact ? 'h-24 w-full max-w-[260px]' : 'h-36 sm:h-40 w-full',
        className
      )}
      aria-hidden="true"
    >
      {/* Floating micro-badges */}
      {!compact && (
        <>
          <div className="float-mid absolute left-3 top-2 z-20 inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold text-emerald-200 backdrop-blur shadow-lg">
            <ShieldCheck className="h-3 w-3 text-emerald-300" />
            ≤10 KM
          </div>
          <div
            className="float-slow absolute right-14 top-1 z-20 inline-flex items-center gap-1 rounded-full border border-sky-400/40 bg-sky-500/20 px-2.5 py-0.5 text-[10px] font-bold text-sky-100 backdrop-blur shadow-lg"
            style={{ animationDelay: '0.8s' }}
          >
            <QrCode className="h-3 w-3 text-sky-300" />
            0 PII QR
          </div>
          <div
            className="float-mid absolute right-2 bottom-9 z-20 rounded-md plate-3d px-2 py-0.5 font-mono text-[10px] font-black tracking-wider text-slate-900"
            style={{ animationDelay: '0.4s' }}
          >
            KA-14
          </div>
        </>
      )}

      {/* Tilted 3D perspective road tile */}
      <div
        className="absolute inset-x-4 bottom-2 h-14 rounded-2xl border border-white/15 bg-gradient-to-b from-slate-800/90 to-slate-950/95 shadow-2xl"
        style={{
          transform: 'perspective(380px) rotateX(56deg)',
          transformOrigin: 'center bottom',
        }}
      >
        {/* Top curb accent */}
        <div className="h-1.5 w-full bg-gradient-to-r from-auto-500/60 via-white/25 to-emerald-500/60" />
        {/* Moving dashed center lane */}
        <div className="road-dash-track absolute inset-x-0 top-1/2 -translate-y-1/2 h-1.5 opacity-85" />
      </div>

      {/* Grounded soft oval shadow */}
      <div
        className={cn(
          'absolute left-1/2 -translate-x-1/2 rounded-full bg-black/45 blur-md',
          compact ? 'bottom-3.5 h-3.5 w-28' : 'bottom-4 h-4 w-44'
        )}
      />

      {/* Detailed layered floating Auto-Rickshaw SVG */}
      <div
        className={cn(
          'turbo-float absolute left-1/2 -translate-x-1/2 z-10',
          compact ? 'bottom-4 w-28' : 'bottom-5 w-44 sm:w-48'
        )}
      >
        <svg
          viewBox="0 0 180 105"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-full h-auto drop-shadow-[0_12px_18px_rgba(0,0,0,0.45)]"
        >
          {/* Ambient headlight beam cone */}
          <polygon
            points="146,56 180,38 180,78"
            fill="url(#auto3d-beam)"
            className="turbo-headlight"
          />

          {/* Speed streaks behind auto */}
          <g className="turbo-speed-line">
            <line x1="6" y1="42" x2="26" y2="42" stroke="#fbbf24" strokeWidth="3" strokeLinecap="round" strokeOpacity="0.8" />
            <line x1="2" y1="56" x2="22" y2="56" stroke="#38bdf8" strokeWidth="2.4" strokeLinecap="round" strokeOpacity="0.65" />
            <line x1="10" y1="69" x2="24" y2="69" stroke="#fbbf24" strokeWidth="2" strokeLinecap="round" strokeOpacity="0.5" />
          </g>

          {/* Subtle roof top rack / meter flag */}
          <rect x="64" y="13" width="38" height="4" rx="2" fill="#fde68a" opacity="0.9" />
          <rect x="78" y="8" width="14" height="6" rx="2" fill="#10b981" stroke="#091a2b" strokeWidth="1.5" />

          {/* Canopy Roof (3D shaded amber/gold) */}
          <path
            d="M36 52V33C36 22 45 15 56 15H105C116 15 125 22 129 33L136 52H36Z"
            fill="url(#auto3d-canopy)"
            stroke="#091a2b"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          {/* Canopy glossy highlight ridge */}
          <path
            d="M49 21H106"
            stroke="#fef3c7"
            strokeWidth="3.5"
            strokeLinecap="round"
            opacity="0.85"
          />

          {/* Front windshield */}
          <path
            d="M101 24H118C122 24 125 26 126.5 31L131 48H101V24Z"
            fill="url(#auto3d-glass)"
            stroke="#091a2b"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <path d="M108 26L104 45" stroke="rgba(255,255,255,0.65)" strokeWidth="2.5" strokeLinecap="round" />

          {/* Passenger open bay */}
          <path
            d="M47 24H92V48H47V24Z"
            fill="#091a2b"
            fillOpacity="0.28"
            stroke="#091a2b"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
          {/* Seat silhouette */}
          <path d="M51 39H85V47H51V39Z" fill="#1e293b" opacity="0.65" />
          {/* Support pillar */}
          <line x1="68" y1="24" x2="68" y2="48" stroke="#091a2b" strokeWidth="2.6" />

          {/* Civic Navy lower body */}
          <path
            d="M31 50H136C143.5 50 148 54.5 148 61.5V74C148 78.2 144.8 81 140 81H36C31.2 81 28 77.8 28 73V54C28 51.5 29.3 50 31 50Z"
            fill="url(#auto3d-body)"
            stroke="#091a2b"
            strokeWidth="2.6"
          />
          {/* Iconic amber waist stripe */}
          <rect x="29.5" y="57" width="114" height="8" rx="3" fill="url(#auto3d-stripe)" />
          {/* Rear vertical bumper detail */}
          <rect x="26" y="61" width="5" height="16" rx="2" fill="#cbd5e1" stroke="#091a2b" strokeWidth="1.5" />

          {/* Glowing headlight */}
          <circle cx="144" cy="60" r="6.5" fill="#fef08a" stroke="#f59e0b" strokeWidth="2" />
          <circle cx="145" cy="59" r="2.5" fill="#ffffff" />

          {/* Front curved fender */}
          <path
            d="M113 78C117 67 126 64 137 67"
            stroke="#fbbf24"
            strokeWidth="4.5"
            strokeLinecap="round"
          />

          {/* Rear wheel */}
          <circle cx="53" cy="82" r="14" fill="#0f172a" stroke="#e2e8f0" strokeWidth="3" />
          <circle cx="53" cy="82" r="5.5" fill="#cbd5e1" />
          <circle cx="53" cy="82" r="2" fill="#0f172a" />

          {/* Front wheel */}
          <circle cx="126" cy="82" r="14" fill="#0f172a" stroke="#e2e8f0" strokeWidth="3" />
          <circle cx="126" cy="82" r="5.5" fill="#cbd5e1" />
          <circle cx="126" cy="82" r="2" fill="#0f172a" />

          {/* Tiny verified badge on side door */}
          <circle cx="88" cy="72" r="5.2" fill="#10b981" stroke="#ffffff" strokeWidth="1.4" />
          <path d="M85.7 72.1L87.3 73.7L90.4 70.3" stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />

          <defs>
            <linearGradient id="auto3d-canopy" x1="36" y1="15" x2="128" y2="52" gradientUnits="userSpaceOnUse">
              <stop stopColor="#fde047" />
              <stop offset="0.55" stopColor="#f59e0b" />
              <stop offset="1" stopColor="#d97706" />
            </linearGradient>
            <linearGradient id="auto3d-body" x1="28" y1="50" x2="148" y2="82" gradientUnits="userSpaceOnUse">
              <stop stopColor="#1e4976" />
              <stop offset="0.6" stopColor="#0f2942" />
              <stop offset="1" stopColor="#091a2b" />
            </linearGradient>
            <linearGradient id="auto3d-stripe" x1="29" y1="57" x2="143" y2="65" gradientUnits="userSpaceOnUse">
              <stop stopColor="#fbbf24" />
              <stop offset="1" stopColor="#f59e0b" />
            </linearGradient>
            <linearGradient id="auto3d-glass" x1="101" y1="24" x2="131" y2="48" gradientUnits="userSpaceOnUse">
              <stop stopColor="#e0f2fe" />
              <stop offset="1" stopColor="#7dd3fc" />
            </linearGradient>
            <linearGradient id="auto3d-beam" x1="146" y1="56" x2="180" y2="56" gradientUnits="userSpaceOnUse">
              <stop stopColor="#fef08a" stopOpacity="0.65" />
              <stop offset="1" stopColor="#fef08a" stopOpacity="0" />
            </linearGradient>
          </defs>
        </svg>
      </div>
    </div>
  );
}
