import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Navigation,
  LogIn,
  UserPlus,
  ShieldCheck,
  QrCode,
  Calculator,
  MapPin,
  Gavel,
  MessageSquareWarning,
  ArrowRight,
  ArrowLeftRight,
  User,
  Car,
  X,
  AlertTriangle,
  Lock,
} from 'lucide-react';
import { BrandLogo } from '../../components/Layout';
import LocationAutocomplete from '../../components/LocationAutocomplete';
import { useAuth } from '../../lib/auth';
import { api } from '../../lib/api';
import { formatINR, getRoleHome } from '../../lib/format';

export default function LandingPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [stands, setStands] = useState([]);
  const [landmarks, setLandmarks] = useState([]);
  const [fareRule, setFareRule] = useState(null);

  const [pickup, setPickup] = useState(null);
  const [drop, setDrop] = useState(null);
  const [approachM, setApproachM] = useState(0);
  const [estimate, setEstimate] = useState(null);
  const [estimating, setEstimating] = useState(false);

  const [registerModalOpen, setRegisterModalOpen] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.allSettled([
      api.get('/api/fares/current'),
      api.get('/api/stands'),
      api.get('/api/stands/landmarks'),
    ]).then(([fareRes, standsRes, lmRes]) => {
      if (!active) return;
      if (fareRes.status === 'fulfilled' && fareRes.value) {
        setFareRule(fareRes.value);
      }
      if (standsRes.status === 'fulfilled') {
        const list = Array.isArray(standsRes.value)
          ? standsRes.value
          : standsRes.value?.stands || standsRes.value?.items || [];
        setStands(list);
      }
      if (lmRes.status === 'fulfilled') {
        const list = Array.isArray(lmRes.value)
          ? lmRes.value
          : lmRes.value?.landmarks || lmRes.value?.items || [];
        setLandmarks(list);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const locationOptions = useMemo(() => {
    const seen = new Set();
    const out = [];
    landmarks.forEach((lm, idx) => {
      const name = String(lm.name || '');
      if (!name || seen.has(name.toLowerCase())) return;
      seen.add(name.toLowerCase());
      out.push({
        key: `lm-${lm.id ?? idx}`,
        name,
        area: lm.area || '',
        lat: Number(lm.lat),
        lng: Number(lm.lng),
        type: lm.type || lm.category || 'landmark',
        standId: lm.stand_id || null,
      });
    });
    stands.forEach((s) => {
      const name = String(s.name || '');
      if (!name) return;
      const existing = out.find((o) => o.name.toLowerCase() === name.toLowerCase());
      if (existing) {
        existing.standId = s.id;
        existing.type = 'stand';
      } else {
        out.push({
          key: `st-${s.id}`,
          name,
          area: s.area || '',
          lat: Number(s.lat),
          lng: Number(s.lng),
          type: 'stand',
          standId: s.id,
        });
      }
    });
    return out;
  }, [landmarks, stands]);

  useEffect(() => {
    if (!pickup || !drop || pickup.key === drop.key) {
      setEstimate(null);
      return undefined;
    }
    let active = true;
    setEstimating(true);
    api
      .post('/api/fares/calculate', {
        pickup_lat: pickup.lat,
        pickup_lng: pickup.lng,
        drop_lat: drop.lat,
        drop_lng: drop.lng,
        pickup_name: pickup.name,
        drop_name: drop.name,
        pickup_approach_m: approachM,
      })
      .then((res) => {
        if (active) setEstimate(res);
      })
      .catch(() => {
        if (active) setEstimate(null);
      })
      .finally(() => {
        if (active) setEstimating(false);
      });
    return () => {
      active = false;
    };
  }, [pickup, drop, approachM]);

  const maxKm = Number(fareRule?.max_distance_km ?? 10);
  const fineAmt = Number(fareRule?.over_distance_fine_amount ?? 500);
  const exceedsLimit =
    estimate &&
    (Boolean(estimate.exceeds_max_distance) || Number(estimate.distance_km) > maxKm);

  const findByKeyword = (kw) =>
    locationOptions.find((o) => o.name.toLowerCase().includes(kw.toLowerCase())) || null;

  const handleBookSubmit = (e) => {
    e.preventDefault();
    if (!pickup || !drop) return;
    const params = new URLSearchParams({
      pickup: pickup.name,
      drop: drop.name,
      plat: String(pickup.lat),
      plng: String(pickup.lng),
      dlat: String(drop.lat),
      dlng: String(drop.lng),
      approach: String(approachM),
    });
    navigate(`/book?${params.toString()}`);
  };

  const policeLink =
    user && (user.role === 'police' || user.role === 'admin')
      ? '/police'
      : '/login?portal=police';

  return (
    <div className="min-h-screen flex flex-col text-slate-900">
      {/* Minimal Clean Navbar */}
      <header className="glass-surface sticky top-0 z-30 border-b border-white/70">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link to="/" className="shrink-0">
            <BrandLogo />
          </Link>

          <div className="flex items-center gap-2 sm:gap-2.5">
            <Link
              to={policeLink}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-xl border border-navy-200 bg-navy-50 px-3 py-2 text-xs font-bold text-navy-900 hover:bg-navy-100 transition"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-navy-700" />
              Traffic Police Portal
            </Link>

            {user ? (
              <Link
                to={getRoleHome(user.role)}
                className="btn-primary py-2 px-3.5 text-xs sm:text-sm"
              >
                My Dashboard
                <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setRegisterModalOpen(true)}
                  className="btn-secondary py-2 px-3.5 text-xs sm:text-sm"
                >
                  <UserPlus className="h-4 w-4" />
                  Register
                </button>
                <Link
                  to="/login"
                  className="btn-primary py-2 px-3.5 text-xs sm:text-sm"
                >
                  <LogIn className="h-4 w-4" />
                  Login
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Focused, Clutter-Free Hero with Book a Ride (2 Location Slots) */}
      <main className="hero-mesh-3d flex-1 flex items-center text-white relative">
        <div
          className="float-slow pointer-events-none absolute -top-16 left-8 h-56 w-56 rounded-full bg-auto-500/20 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="float-mid pointer-events-none absolute bottom-6 right-10 h-64 w-64 rounded-full bg-emerald-400/15 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative z-10 mx-auto w-full max-w-5xl px-4 py-6 sm:px-6 sm:py-8 space-y-5">
          {/* Primary Card: Book a Ride (Pickup + Destination) */}
          <div className="mx-auto max-w-2xl rounded-3xl border border-white/25 bg-gradient-to-br from-white via-[#fbfdff] to-[#f1f5fb] text-slate-900 p-5 sm:p-6 shadow-[0_28px_60px_-14px_rgba(0,0,0,0.48),inset_0_1.5px_0_rgba(255,255,255,1)]">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-navy-900 flex items-center gap-2">
                  <Navigation className="h-6 w-6 text-auto-500" />
                  Book a Ride
                </h1>
                <p className="mt-0.5 text-xs font-semibold text-slate-500">
                  {fareRule?.label || '2027 standardized prepaid system'} • Shivamogga
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-[11px] font-bold text-emerald-700">
                  Min {formatINR(fareRule?.minimum_fare ?? 35)}
                </span>
                <span className="rounded-full bg-red-50 border border-red-200 px-2.5 py-1 text-[11px] font-bold text-red-700">
                  Max {maxKm} km
                </span>
              </div>
            </div>

            <form onSubmit={handleBookSubmit} className="mt-4 space-y-2.5">
              {/* Slot 1: Pickup Location */}
              <LocationAutocomplete
                id="landing-pickup"
                label="Pickup Location"
                placeholder="Type or select pickup location…"
                options={locationOptions}
                value={pickup}
                onChange={setPickup}
                pinColor="text-emerald-600"
                allowCurrentLocation
                allowMapPick
                mapMode="pickup"
                required
              />

              {/* Swap button centered between the two slots */}
              <div className="flex items-center justify-center -my-1">
                <button
                  type="button"
                  onClick={() => {
                    const p = pickup;
                    setPickup(drop);
                    setDrop(p);
                  }}
                  title="Swap pickup and destination"
                  className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-semibold text-slate-600 hover:bg-navy-50 hover:border-navy-200 hover:text-navy-900 transition"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  Swap
                </button>
              </div>

              {/* Slot 2: Destination Location */}
              <LocationAutocomplete
                id="landing-drop"
                label="Destination"
                placeholder="Type or select destination…"
                options={locationOptions}
                value={drop}
                onChange={setDrop}
                pinColor="text-auto-500"
                allowMapPick
                mapMode="drop"
                required
              />

              {/* Quick route fill suggestions */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-[11px] font-semibold text-slate-400">Popular:</span>
                <button
                  type="button"
                  onClick={() => {
                    const p = findByKeyword('city bus stand');
                    const d = findByKeyword('jnnce');
                    if (p) setPickup(p);
                    if (d) setDrop(d);
                  }}
                  className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-navy-900 hover:border-auto-400 hover:bg-amber-50 transition"
                >
                  City Bus Stand → JNNCE (5.2 km)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const p = findByKeyword('city bus stand');
                    const d = findByKeyword('railway station');
                    if (p) setPickup(p);
                    if (d) setDrop(d);
                  }}
                  className="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-navy-900 hover:border-auto-400 hover:bg-amber-50 transition"
                >
                  Bus Stand → Railway Stn (1.2 km)
                </button>
              </div>

              {/* Driver Approach Convenience Fee Selector */}
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                  Distance to Pickup:
                </span>
                {[
                  { m: 0, label: '0 m (₹0)' },
                  { m: 250, label: '250 m (+₹5)' },
                  { m: 500, label: '500 m (+₹10)' },
                  { m: 1000, label: '1 km (+₹20)' },
                ].map((opt) => (
                  <button
                    key={opt.m}
                    type="button"
                    onClick={() => setApproachM(opt.m)}
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-bold transition ${
                      approachM === opt.m
                        ? 'border-sky-700 bg-sky-700 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-sky-300 hover:bg-sky-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {/* Live Fare Estimate Preview */}
              {(estimating || estimate) && (
                <div
                  className={`rounded-2xl border p-3.5 flex flex-wrap items-center justify-between gap-3 ${
                    exceedsLimit
                      ? 'border-red-300 bg-red-50 text-red-950'
                      : 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
                  }`}
                >
                  {estimating && !estimate ? (
                    <span className="text-xs font-semibold text-slate-600">Calculating standardized fare…</span>
                  ) : estimate ? (
                    <>
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5 text-xs font-bold">
                          {exceedsLimit ? (
                            <>
                              <AlertTriangle className="h-4 w-4 text-red-600" />
                              Exceeds {maxKm} km limit • {formatINR(fineAmt)} fine applies
                            </>
                          ) : (
                            <>
                              <Navigation className="h-3.5 w-3.5 text-emerald-700" />
                              Within {maxKm} km authorized auto limit
                            </>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-700">
                          ~{Number(estimate.distance_km).toFixed(2)} km • ~{estimate.est_duration_min} min
                          {Number(estimate.pickup_convenience_fee) > 0 && (
                            <span className="ml-1.5 font-semibold text-sky-800">
                              • Incl. {formatINR(estimate.pickup_convenience_fee)} approach fee ({Math.round(estimate.pickup_approach_m)} m)
                            </span>
                          )}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                          Est. Fare
                        </p>
                        <p className="text-2xl font-black tabular-nums text-navy-900 leading-none">
                          {formatINR(estimate.total_fare)}
                        </p>
                      </div>
                    </>
                  ) : null}
                </div>
              )}

              <button
                type="submit"
                disabled={!pickup || !drop || pickup.key === drop.key}
                className="btn-amber w-full py-3 text-sm sm:text-base font-extrabold disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Navigation className="h-4 w-4" />
                {pickup && drop ? 'Continue to Book Ride' : 'Select Pickup & Destination to Book'}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>
          </div>

          {/* Only the 4 most useful quick links */}
          <div className="mx-auto max-w-3xl grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: 'Verify Auto QR', to: '/verify', icon: QrCode },
              { label: 'Fare Calculator', to: '/fare-calculator', icon: Calculator },
              { label: 'Auto Stands', to: '/stands', icon: MapPin },
              { label: 'e-Challans', to: '/challans', icon: Gavel },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className="flex flex-col items-center gap-2 rounded-2xl border border-white/15 bg-white/10 px-3 py-3.5 text-center backdrop-blur transition hover:bg-white/20 hover:-translate-y-0.5"
                >
                  <Icon className="h-5 w-5 text-auto-300" />
                  <span className="text-xs font-bold text-white">{item.label}</span>
                </Link>
              );
            })}
          </div>
          <div className="text-center">
            <Link
              to="/grievances"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300 hover:text-white transition"
            >
              <MessageSquareWarning className="h-3.5 w-3.5 text-auto-400" />
              Safety Grievance Portal →
            </Link>
          </div>
        </div>
      </main>

      {/* Register Account Type Choice Modal (ONLY Passenger & Driver — NO Police!) */}
      {registerModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="register-choice-title"
          onClick={() => setRegisterModalOpen(false)}
        >
          <div
            className="modal-pop-3d w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="register-choice-title" className="text-xl font-extrabold text-navy-900">
                  Create an Account
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Choose whether you want a Passenger or Driver account.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRegisterModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3">
              <Link
                to="/register"
                onClick={() => setRegisterModalOpen(false)}
                className="group flex items-center gap-4 rounded-2xl border-2 border-slate-200 bg-slate-50/70 p-4 hover:border-navy-900 hover:bg-navy-50/50 transition"
              >
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-white">
                  <User className="h-6 w-6" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-extrabold text-navy-900">Passenger Account</p>
                  <p className="text-xs text-slate-500">
                    Book prepaid autos, get receipts &amp; report grievances.
                  </p>
                </div>
                <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-navy-900 group-hover:translate-x-0.5 transition" />
              </Link>

              <Link
                to="/driver-register"
                onClick={() => setRegisterModalOpen(false)}
                className="group flex items-center gap-4 rounded-2xl border-2 border-slate-200 bg-amber-50/40 p-4 hover:border-auto-500 hover:bg-amber-50 transition"
              >
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-auto-500 text-navy-950">
                  <Car className="h-6 w-6" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-extrabold text-navy-900">Driver Account</p>
                  <p className="text-xs text-slate-500">
                    Register your auto-rickshaw, licence &amp; permits for verification.
                  </p>
                </div>
                <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-amber-700 group-hover:translate-x-0.5 transition" />
              </Link>
            </div>

            <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[11px] text-slate-600">
              <Lock className="h-3.5 w-3.5 text-navy-700 shrink-0 mt-0.5" />
              <span>
                <strong>Traffic Police accounts</strong> are issued privately and cannot be self-registered.{' '}
                <Link
                  to="/login?portal=police"
                  onClick={() => setRegisterModalOpen(false)}
                  className="font-bold text-navy-900 underline"
                >
                  Officer Sign In →
                </Link>
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Minimal Footer */}
      <footer className="border-t border-slate-200/80 glass-surface">
        <div className="mx-auto max-w-6xl px-4 py-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <p className="font-semibold text-navy-900">NammaAuto Shivamogga</p>
          <p>{fareRule?.label || '2027 standardized prepaid system'}</p>
        </div>
      </footer>
    </div>
  );
}
