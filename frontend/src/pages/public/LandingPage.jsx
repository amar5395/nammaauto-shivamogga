import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Navigation,
  QrCode,
  Calculator,
  MessageSquareWarning,
  UserPlus,
  ShieldCheck,
  MapPin,
  ArrowRight,
  CheckCircle2,
  Clock,
  IndianRupee,
  BadgeCheck,
  FileText,
  Sparkles,
  LogIn,
  AlertTriangle,
  Gavel,
} from 'lucide-react';
import { BrandLogo } from '../../components/Layout';
import Tilt3DCard from '../../components/Tilt3DCard';
import Auto3DStage from '../../components/Auto3DStage';
import { useAuth } from '../../lib/auth';
import { api } from '../../lib/api';
import { formatINR, getRoleHome, CITY_BUS_STAND, JNNCE_COLLEGE } from '../../lib/format';

export default function LandingPage() {
  const { user } = useAuth();
  const [fare, setFare] = useState(null);
  const [standsCount, setStandsCount] = useState(12);
  const [sampleFare, setSampleFare] = useState(null);

  useEffect(() => {
    let active = true;
    api
      .get('/api/fares/current')
      .then((d) => {
        if (active && d) setFare(d);
      })
      .catch(() => {});

    api
      .get('/api/stands')
      .then((d) => {
        if (!active) return;
        const list = Array.isArray(d) ? d : d?.stands || d?.items || [];
        if (list.length) setStandsCount(list.length);
      })
      .catch(() => {});

    api
      .post('/api/fares/calculate', {
        pickup_lat: CITY_BUS_STAND.lat,
        pickup_lng: CITY_BUS_STAND.lng,
        drop_lat: JNNCE_COLLEGE.lat,
        drop_lng: JNNCE_COLLEGE.lng,
        pickup_name: CITY_BUS_STAND.name,
        drop_name: JNNCE_COLLEGE.name,
      })
      .then((d) => {
        if (active && d?.total_fare) setSampleFare(d);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  const shortcuts = [
    {
      title: 'Book Prepaid Auto',
      desc: 'One-click City Bus Stand → JNNCE College (5.20 km • Within 10 km limit).',
      to: '/book?preset=cbs-jnnce',
      icon: Navigation,
      accent: 'bg-auto-500 text-navy-950',
      badge: '≤10 km Legal Route',
    },
    {
      title: 'Verify Auto by QR',
      desc: 'Scan driver ID or vehicle sticker to check ACTIVE / SUSPENDED status live.',
      to: '/verify',
      icon: QrCode,
      accent: 'bg-emerald-600 text-white',
      badge: 'Zero PII in QR',
    },
    {
      title: 'Standardized Fare Calculator',
      desc: 'Transparent Traffic Police approved meter chart before you board.',
      to: '/fare-calculator',
      icon: Calculator,
      accent: 'bg-navy-900 text-white',
    },
    {
      title: 'Report Grievance',
      desc: 'Report overcharging, refusal, or QR mismatch with AI-assisted tagging.',
      to: '/grievances',
      icon: MessageSquareWarning,
      accent: 'bg-red-600 text-white',
    },
    {
      title: 'Register as Driver',
      desc: 'Digital onboarding for Shivamogga auto drivers with vehicle & permit upload.',
      to: '/driver-register',
      icon: UserPlus,
      accent: 'bg-sky-600 text-white',
    },
    {
      title: 'e-Challan & Legal Rights',
      desc: 'Check notices, verify SHA-256 evidence hashes, contest objections, or compound eligible fines.',
      to: '/challans',
      icon: Gavel,
      accent: 'bg-indigo-600 text-white',
      badge: 'Sec. 136A & BSA 63',
    },
    {
      title: 'Traffic Police Portal',
      desc: 'Command center for approvals, permits, inspections, violations & analytics.',
      to: user && (user.role === 'police' || user.role === 'admin') ? '/police' : '/login',
      icon: ShieldCheck,
      accent: 'bg-slate-800 text-white',
    },
  ];

  return (
    <div className="min-h-screen text-slate-900 flex flex-col">
      {/* Top Navbar */}
      <header className="glass-surface sticky top-0 z-30 border-b border-white/70">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link to="/" className="shrink-0">
            <BrandLogo />
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <Link to="/stands" className="hover:text-navy-900 transition">Auto Stands</Link>
            <Link to="/fare-calculator" className="hover:text-navy-900 transition">Fare Chart</Link>
            <Link to="/verify" className="hover:text-navy-900 transition">Verify QR</Link>
            <Link to="/challans" className="hover:text-navy-900 transition">e-Challans</Link>
            <Link to="/grievances" className="hover:text-navy-900 transition">Grievances</Link>
          </nav>

          <div className="flex items-center gap-2.5">
            {user ? (
              <Link to={getRoleHome(user.role)} className="btn-primary py-2 px-3.5 text-xs sm:text-sm">
                My Dashboard
                <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <>
                <Link to="/register" className="hidden sm:inline-flex btn-secondary py-2 px-3.5 text-xs sm:text-sm">
                  Register
                </Link>
                <Link to="/login" className="btn-primary py-2 px-3.5 text-xs sm:text-sm">
                  <LogIn className="h-4 w-4" />
                  Sign In / Demo
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="hero-mesh-3d text-white">
        {/* Ambient drifting 3D orbs */}
        <div
          className="float-slow pointer-events-none absolute -top-16 left-10 h-56 w-56 rounded-full bg-auto-500/20 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="float-mid pointer-events-none absolute bottom-0 right-12 h-64 w-64 rounded-full bg-emerald-400/15 blur-3xl"
          aria-hidden="true"
        />
        <div className="relative z-10 mx-auto max-w-7xl px-4 pt-12 pb-16 sm:px-6 sm:pt-16 sm:pb-20 lg:px-8 lg:pt-20 lg:pb-24">
          <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-center">
            <div className="lg:col-span-7 space-y-6">
              <div className="inline-flex flex-wrap items-center gap-2 rounded-full border border-auto-400/40 bg-auto-500/15 px-3.5 py-1.5 text-xs font-semibold text-auto-200 backdrop-blur shadow-lg">
                <Sparkles className="h-3.5 w-3.5 text-auto-400" />
                Shivamogga Smart Auto Network
              </div>

              <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.12] drop-shadow-sm">
                Safe, Verified &amp; Fair <span className="text-auto-400">Prepaid Autos</span> Across Shivamogga
              </h1>

              <p className="max-w-2xl text-base sm:text-lg text-slate-200 leading-relaxed">
                Book authorized prepaid auto-rickshaws, scan QR codes to verify drivers and permits before boarding, view Traffic Police approved fares, and file safety grievances in seconds.
              </p>

              <div className="flex flex-wrap gap-3 pt-1">
                <Link to="/book?preset=cbs-jnnce" className="btn-amber px-5 py-3 text-sm sm:text-base">
                  <Navigation className="h-4 w-4" />
                  Book: City Bus Stand → JNNCE College
                </Link>
                <Link
                  to="/verify"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 px-5 py-3 text-sm sm:text-base font-semibold text-white backdrop-blur shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_3px_0_rgba(0,0,0,0.2)] transition hover:bg-white/20 hover:-translate-y-0.5 active:translate-y-0.5"
                >
                  <QrCode className="h-4 w-4 text-auto-300" />
                  Verify Auto by QR
                </Link>
              </div>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 text-xs sm:text-sm text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <BadgeCheck className="h-4 w-4 text-emerald-400" />
                  {standsCount} Authorized Stands
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  QR Privacy Protected
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-auto-400" />
                  Official Fare Chart
                </span>
                <span className="inline-flex items-center gap-1.5 text-amber-200 font-semibold">
                  <AlertTriangle className="h-4 w-4 text-amber-400" />
                  Max {fare?.max_distance_km ?? 10} km Limit
                </span>
              </div>

              {/* 3D Perspective Floating Auto-Rickshaw Stage */}
              <div className="pt-2 max-w-md">
                <Auto3DStage />
              </div>
            </div>

            {/* Live Fare Snapshot Card (3D Tilt) */}
            <div className="lg:col-span-5">
              <Tilt3DCard
                maxTilt={4.5}
                className="rounded-3xl border border-white/25 bg-gradient-to-br from-white via-[#fbfdff] to-[#f1f5fb] text-slate-900 p-6 shadow-[0_28px_60px_-14px_rgba(0,0,0,0.48),inset_0_1.5px_0_rgba(255,255,255,1)]"
              >
                <div className="flex items-center justify-between gap-2 pb-4 border-b border-slate-100">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-navy-700">
                      Live Approved Fare Snapshot
                    </p>
                    <h2 className="text-lg font-extrabold text-slate-900">
                      {fare?.label || 'Shivamogga Standard Tariff'}
                    </h2>
                  </div>
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-bold text-emerald-700">
                    v{fare?.version || '2026.1'} Active
                  </span>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div className="rounded-2xl bg-slate-50 p-3.5 border border-slate-200/80">
                    <p className="text-[11px] font-semibold uppercase text-slate-500">Minimum Fare</p>
                    <p className="mt-1 text-2xl font-extrabold text-navy-900 tabular-nums">
                      {formatINR(fare?.minimum_fare ?? 35)}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      First {fare?.base_distance_km ?? 1.5} km
                    </p>
                  </div>
                  <div className="rounded-2xl bg-slate-50 p-3.5 border border-slate-200/80">
                    <p className="text-[11px] font-semibold uppercase text-slate-500">Per Km Rate</p>
                    <p className="mt-1 text-2xl font-extrabold text-navy-900 tabular-nums">
                      {formatINR(fare?.per_km_rate ?? 18)}
                    </p>
                    <p className="text-[11px] text-slate-500">After base distance</p>
                  </div>
                  <div className="rounded-2xl bg-amber-50/70 p-3 border border-amber-200/70">
                    <p className="text-[11px] font-semibold uppercase text-amber-800">Night Surcharge</p>
                    <p className="mt-0.5 text-lg font-extrabold text-amber-900">
                      +{fare?.night_surcharge_pct ?? 25}%
                    </p>
                    <p className="text-[11px] text-amber-800/80">
                      {fare?.night_start_hour ?? 22}:00 – {fare?.night_end_hour ?? 5}:00
                    </p>
                  </div>
                  <div className="rounded-2xl bg-emerald-50/70 p-3 border border-emerald-200/70">
                    <p className="text-[11px] font-semibold uppercase text-emerald-800">Prepaid Fee</p>
                    <p className="mt-0.5 text-lg font-extrabold text-emerald-900">
                      {formatINR(fare?.prepaid_fee ?? 5)}
                    </p>
                    <p className="text-[11px] text-emerald-800/80">Digital receipt incl.</p>
                  </div>
                </div>

                {/* 10 km Max Limit & Over-Distance Fine Strip */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-900">
                  <span className="inline-flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="h-3.5 w-3.5 text-red-600 shrink-0" />
                    Max Limit: {fare?.max_distance_km ?? 10} km
                  </span>
                  <span className="rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                    Fine &gt;{fare?.max_distance_km ?? 10} km: {formatINR(fare?.over_distance_fine_amount ?? 500)}
                  </span>
                </div>

                <div className="mt-3 rounded-2xl bg-navy-900 p-4 text-white space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-[11px] font-semibold text-auto-300 uppercase tracking-wide">
                          Demo Route Estimate
                        </p>
                        {sampleFare?.exceeds_max_distance || Number(sampleFare?.distance_km) > (fare?.max_distance_km ?? 10) ? (
                          <span className="rounded-full bg-red-500/90 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-white">
                            &gt;{sampleFare?.max_distance_km ?? fare?.max_distance_km ?? 10} km Limit • {formatINR(sampleFare?.over_distance_fine ?? fare?.over_distance_fine_amount ?? 500)} Fine
                          </span>
                        ) : (
                          <span className="rounded-full bg-emerald-500/90 px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wide text-white">
                            ✓ Within {fare?.max_distance_km ?? 10} km Limit
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-bold truncate mt-0.5">City Bus Stand → JNNCE College</p>
                      <p className="text-[11px] text-slate-300">
                        {sampleFare ? `~${Number(sampleFare.distance_km).toFixed(2)} km • ~${sampleFare.est_duration_min} min` : '~5.20 km • Within 10 km Limit'}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-2xl font-black text-auto-400 tabular-nums">
                        {sampleFare ? formatINR(sampleFare.total_fare) : '₹99'}
                      </p>
                      <Link
                        to="/book?preset=cbs-jnnce"
                        className="text-[11px] font-semibold text-white underline hover:text-auto-300"
                      >
                        Book Now →
                      </Link>
                    </div>
                  </div>
                  <div className="flex items-center justify-between border-t border-white/10 pt-2 text-[11px]">
                    <span className="text-emerald-300 font-semibold">Short station hop?</span>
                    <Link
                      to="/book"
                      className="font-bold text-auto-300 hover:underline"
                    >
                      City Bus Stand → Railway Station (1.21 km) →
                    </Link>
                  </div>
                </div>
              </Tilt3DCard>
            </div>
          </div>
        </div>
      </section>

      {/* Floating 3D Trust Stats Strip overlapping bottom of hero */}
      <section className="relative z-20 mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8 -mt-8 sm:-mt-10">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {[
            {
              value: `${standsCount}`,
              label: 'Authorized Stands',
              sub: 'Live availability map',
              icon: MapPin,
              iconClass: 'bg-gradient-to-br from-navy-700 to-navy-900 text-auto-400',
            },
            {
              value: `${fare?.max_distance_km ?? 10} km`,
              label: 'Max Auto Limit',
              sub: `${formatINR(fare?.over_distance_fine_amount ?? 500)} fine if exceeded`,
              icon: ShieldCheck,
              iconClass: 'bg-gradient-to-br from-amber-300 to-amber-500 text-navy-950',
            },
            {
              value: formatINR(fare?.minimum_fare ?? 35),
              label: 'Base Min Fare',
              sub: `First ${fare?.base_distance_km ?? 1.5} km approved`,
              icon: IndianRupee,
              iconClass: 'bg-gradient-to-br from-emerald-500 to-emerald-700 text-white',
            },
            {
              value: '0 PII',
              label: 'Private QR Verify',
              sub: 'Zero data stored in QR',
              icon: QrCode,
              iconClass: 'bg-gradient-to-br from-sky-500 to-blue-700 text-white',
            },
          ].map((stat) => {
            const Icon = stat.icon;
            return (
              <div
                key={stat.label}
                className="civic-card-3d flex items-center gap-3 p-3.5 sm:p-4"
              >
                <div className={`icon-cube-3d h-10 w-10 shrink-0 ${stat.iconClass}`}>
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-lg sm:text-xl font-black tracking-tight text-navy-900 leading-tight tabular-nums">
                    {stat.value}
                  </p>
                  <p className="text-[11px] font-bold text-slate-700 truncate">{stat.label}</p>
                  <p className="text-[10px] text-slate-500 truncate">{stat.sub}</p>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* One-click Service Shortcuts */}
      <section className="mx-auto w-full max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="mb-8 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-auto-600">Citizen Services</p>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-navy-900">
              Everything in One Unified Portal
            </h2>
          </div>
          <Link to="/stands" className="inline-flex items-center gap-1.5 text-sm font-semibold text-navy-800 hover:underline">
            <MapPin className="h-4 w-4 text-auto-600" />
            Explore Shivamogga Auto Stands Map
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {shortcuts.map((item) => {
            const Icon = item.icon;
            return (
              <Tilt3DCard
                key={item.title}
                as={Link}
                to={item.to}
                maxTilt={5}
                className="group civic-card-3d flex flex-col justify-between p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className={`icon-cube-3d h-11 w-11 ${item.accent}`}>
                      <Icon className="h-5 w-5" />
                    </div>
                    {item.badge && (
                      <span className="rounded-full bg-amber-100 border border-amber-200 px-2.5 py-0.5 text-[10px] font-bold text-amber-900 shadow-sm">
                        {item.badge}
                      </span>
                    )}
                  </div>
                  <h3 className="mt-4 text-base font-bold text-slate-900 group-hover:text-navy-900">
                    {item.title}
                  </h3>
                  <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">{item.desc}</p>
                </div>
                <div className="mt-4 inline-flex items-center gap-1 text-xs font-bold text-navy-800">
                  Open Service
                  <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-1" />
                </div>
              </Tilt3DCard>
            );
          })}
        </div>
      </section>

      {/* 3-Step How It Works */}
      <section className="border-y border-slate-200 bg-white py-12">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-10">
            <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">How It Works</p>
            <h2 className="mt-1 text-2xl sm:text-3xl font-extrabold text-navy-900">
              Three Steps to a Verified, Transparent Ride
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
            {[
              {
                step: '01',
                title: 'Scan & Verify Auto',
                desc: 'Check the driver’s photo, permit status, and vehicle registration using the QR sticker on the windshield or ID card.',
                icon: QrCode,
              },
              {
                step: '02',
                title: 'Know Standardized Fare',
                desc: 'See the exact Traffic Police approved fare estimate using road-adjusted distance before starting your journey.',
                icon: IndianRupee,
              },
              {
                step: '03',
                title: 'Ride & Digital Receipt',
                desc: 'Complete your trip with a downloadable PDF receipt. Rate your driver or report overcharging anytime.',
                icon: FileText,
              },
            ].map((s) => {
              const Icon = s.icon;
              return (
                <div key={s.step} className="civic-card-3d group relative p-6">
                  <span className="text-4xl font-black text-navy-100 absolute right-5 top-4 select-none">
                    {s.step}
                  </span>
                  <div className="icon-cube-3d h-11 w-11 bg-gradient-to-br from-navy-700 to-navy-900 text-auto-400">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="mt-4 text-lg font-bold text-slate-900">{s.title}</h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">{s.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* CTA Strip */}
      <section className="mx-auto w-full max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="hero-mesh-3d rounded-3xl px-6 py-8 sm:px-10 sm:py-10 text-white flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="relative z-10 space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-auto-300 uppercase tracking-wider">
              <Clock className="h-3.5 w-3.5" />
              Try Demo Accounts Instantly
            </div>
            <h2 className="text-2xl font-extrabold">Explore Passenger, Driver, Police &amp; Admin Portals</h2>
            <p className="text-sm text-slate-300">
              Use one-click demo logins to test real prepaid booking, live WebSocket dispatch, QR verification, inspections, and compliance PDF reports.
            </p>
          </div>
          <div className="relative z-10 flex flex-wrap gap-3 shrink-0">
            <Link to="/login" className="btn-amber px-5 py-3">
              Open Demo Login
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              to="/driver-register"
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 px-5 py-3 text-sm font-semibold text-white hover:bg-white/20 transition"
            >
              Driver Onboarding
            </Link>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="mt-auto border-t border-slate-200/80 glass-surface">
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <p className="font-semibold text-navy-900">
            NammaAuto Shivamogga — Integrated Prepaid Auto &amp; Passenger Safety Portal
          </p>
          <p>Shivamogga Traffic Police • Sample KA-14 registry data for demonstration</p>
        </div>
      </footer>
    </div>
  );
}
