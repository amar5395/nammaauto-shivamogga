import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Navigation,
  MapPin,
  Calculator,
  QrCode,
  MessageSquareWarning,
  ArrowRight,
  Clock,
  ShieldCheck,
  Car,
  IndianRupee,
  XCircle,
  History,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import Layout from '../../components/Layout';
import StatusBadge from '../../components/StatusBadge';
import StatCard from '../../components/StatCard';
import EmptyState from '../../components/EmptyState';
import LoadingSpinner from '../../components/LoadingSpinner';
import Modal from '../../components/Modal';
import Tilt3DCard from '../../components/Tilt3DCard';
import { useAuth } from '../../lib/auth';
import { api } from '../../lib/api';
import { useLiveEvents } from '../../lib/ws';
import { useToast } from '../../lib/toast';
import {
  CITY_BUS_STAND,
  formatDateTime,
  formatINR,
} from '../../lib/format';

const ACTIVE_STATUSES = ['requested', 'accepted', 'arrived', 'in_progress'];

export default function PassengerDashboard() {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [trips, setTrips] = useState([]);
  const [fareRule, setFareRule] = useState(null);
  const [standsCount, setStandsCount] = useState(0);
  const [grievancesCount, setGrievancesCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const [cancelTrip, setCancelTrip] = useState(null);
  const [cancelReason, setCancelReason] = useState('Plans changed');
  const [cancelling, setCancelling] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [tripsRes, fareRes, standsRes, grvRes] = await Promise.allSettled([
        api.get('/api/trips'),
        api.get('/api/fares/current'),
        api.get('/api/stands'),
        api.get('/api/grievances'),
      ]);

      if (tripsRes.status === 'fulfilled') {
        const list = Array.isArray(tripsRes.value)
          ? tripsRes.value
          : tripsRes.value?.trips || tripsRes.value?.items || [];
        setTrips(list);
      }
      if (fareRes.status === 'fulfilled' && fareRes.value) {
        setFareRule(fareRes.value);
      }
      if (standsRes.status === 'fulfilled') {
        const list = Array.isArray(standsRes.value)
          ? standsRes.value
          : standsRes.value?.stands || standsRes.value?.items || [];
        setStandsCount(list.length);
      }
      if (grvRes.status === 'fulfilled') {
        const list = Array.isArray(grvRes.value)
          ? grvRes.value
          : grvRes.value?.grievances || grvRes.value?.items || [];
        setGrievancesCount(list.length);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useLiveEvents(
    useCallback(
      (evt) => {
        if (['booking_created', 'trip_updated', 'fare_updated', 'grievance_updated'].includes(evt?.type)) {
          loadData();
          if (evt?.type === 'trip_updated') {
            toast.info('Trip status updated in real time.');
          }
        }
      },
      [loadData, toast]
    ),
    Boolean(user)
  );

  const activeTrip = useMemo(
    () => trips.find((t) => ACTIVE_STATUSES.includes(String(t.status || '').toLowerCase())) || null,
    [trips]
  );

  const completedCount = useMemo(
    () => trips.filter((t) => t.status === 'completed').length,
    [trips]
  );

  const recentTrips = useMemo(() => trips.slice(0, 4), [trips]);

  const handleConfirmCancel = async () => {
    if (!cancelTrip) return;
    setCancelling(true);
    try {
      await api.post(`/api/trips/${cancelTrip.id}/cancel`, {
        reason: cancelReason.trim() || 'Cancelled by passenger',
      });
      toast.success(`Trip ${cancelTrip.trip_ref} cancelled.`);
      setCancelTrip(null);
      loadData();
    } catch (err) {
      toast.error(err.message || 'Unable to cancel trip.');
    } finally {
      setCancelling(false);
    }
  };

  const quickActions = [
    {
      title: 'Book Auto',
      desc: 'Standardized prepaid ride from any stand',
      to: '/book',
      icon: Navigation,
      tone: 'bg-navy-900 text-white',
    },
    {
      title: 'City Bus Stand → JNNCE College',
      desc: 'One-click campus route • 5.2 km (within 10 km limit)',
      to: '/book?preset=cbs-jnnce',
      icon: Sparkles,
      tone: 'bg-auto-500 text-navy-950',
      badge: '1-Click',
    },
    {
      title: 'Fare Calculator',
      desc: 'Check official meter chart before boarding',
      to: '/fare-calculator',
      icon: Calculator,
      tone: 'bg-sky-600 text-white',
    },
    {
      title: 'Auto Stands Map',
      desc: `${standsCount || 12} authorized Shivamogga stands`,
      to: '/stands',
      icon: MapPin,
      tone: 'bg-indigo-600 text-white',
    },
    {
      title: 'Verify QR',
      desc: 'Scan driver ID or vehicle sticker live',
      to: '/verify',
      icon: QrCode,
      tone: 'bg-emerald-600 text-white',
    },
    {
      title: 'Report Grievance',
      desc: 'Overcharging, refusal, or QR mismatch',
      to: '/grievances',
      icon: MessageSquareWarning,
      tone: 'bg-red-600 text-white',
    },
  ];

  const firstName = user?.full_name?.split(' ')[0] || 'Citizen';

  if (loading) {
    return (
      <Layout title="Passenger Dashboard">
        <LoadingSpinner fullPage label="Loading your Shivamogga travel hub…" />
      </Layout>
    );
  }

  return (
    <Layout title="Passenger Dashboard">
      <div className="space-y-6">
        {/* Warm Welcome Banner */}
        <section className="hero-mesh-3d relative overflow-hidden rounded-3xl p-6 sm:p-8 text-white shadow-elevated">
          <div className="float-slow pointer-events-none absolute -right-12 -top-12 h-56 w-56 rounded-full bg-auto-500/20 blur-2xl" />
          <div className="float-mid pointer-events-none absolute left-1/3 -bottom-16 h-40 w-40 rounded-full bg-sky-400/15 blur-2xl" />
          <div className="relative flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
            <div className="max-w-2xl">
              <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[11px] font-semibold text-auto-300 border border-white/10">
                <ShieldCheck className="h-3.5 w-3.5" />
                Shivamogga Traffic Police • Verified Prepaid Auto Network
              </div>
              <h1 className="mt-3 text-2xl sm:text-3xl font-extrabold tracking-tight">
                Namaskara, {firstName} 👋
              </h1>
              <p className="mt-1.5 text-sm text-slate-200">
                Travel safely across Shivamogga with transparent standardized fares, verified drivers,
                QR identity checks, and instant digital receipts.
              </p>
            </div>
            <div className="flex flex-wrap gap-3 shrink-0">
              <Link to="/book?preset=cbs-jnnce" className="btn-amber">
                <Navigation className="h-4 w-4" />
                Book CBS → JNNCE (5.2 km)
              </Link>
              <Link
                to="/verify"
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-white/20"
              >
                <QrCode className="h-4 w-4" />
                Verify Driver QR
              </Link>
            </div>
          </div>
        </section>

        {/* Active Trip Live Tracker Card */}
        {activeTrip && (
          <section className="civic-card-3d overflow-hidden border-2 border-auto-400">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-amber-50 border-b border-amber-200 px-5 py-3">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="flex h-2.5 w-2.5 rounded-full bg-emerald-500 animate-pulse" />
                <p className="text-sm font-extrabold text-navy-900">Active Trip Tracker</p>
                <span className="rounded-lg bg-white px-2 py-0.5 font-mono text-xs font-bold text-navy-900 border border-amber-200">
                  {activeTrip.trip_ref}
                </span>
                {(activeTrip.over_limit_flag ||
                  Number(activeTrip.distance_km || 0) > Number(activeTrip.max_distance_km ?? 10)) && (
                  <span className="rounded-full bg-red-100 border border-red-300 px-2 py-0.5 text-[10px] font-extrabold text-red-800 inline-flex items-center gap-1">
                    <AlertTriangle className="h-3 w-3" />
                    &gt;{activeTrip.max_distance_km ?? 10} km •{' '}
                    {formatINR(activeTrip.over_distance_fine || 500)} Fine
                  </span>
                )}
              </div>
              <StatusBadge status={activeTrip.status} />
            </div>

            <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-center">
              {/* Route */}
              <div className="lg:col-span-5 space-y-2.5">
                <div className="flex items-start gap-2.5">
                  <span className="mt-1 h-3 w-3 rounded-full bg-emerald-600 shrink-0 ring-4 ring-emerald-50" />
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Pickup</p>
                    <p className="text-sm font-bold text-slate-900 truncate">{activeTrip.pickup_name}</p>
                  </div>
                </div>
                <div className="ml-1.5 h-5 border-l-2 border-dashed border-slate-300" />
                <div className="flex items-start gap-2.5">
                  <span className="mt-1 h-3 w-3 rounded-full bg-red-600 shrink-0 ring-4 ring-red-50" />
                  <div className="min-w-0">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Drop</p>
                    <p className="text-sm font-bold text-slate-900 truncate">{activeTrip.drop_name}</p>
                  </div>
                </div>
              </div>

              {/* Driver & Vehicle */}
              <div className="lg:col-span-4 rounded-xl bg-slate-50 border border-slate-200 p-3.5">
                {activeTrip.driver_name || activeTrip.driver?.full_name ? (
                  <div className="flex items-center gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-auto-400">
                      <Car className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {activeTrip.driver_name || activeTrip.driver?.full_name}
                      </p>
                      <p className="font-mono text-xs font-bold text-navy-700">
                        {activeTrip.vehicle_reg_number || activeTrip.vehicle?.vehicle_reg_number || 'Assigning vehicle…'}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {activeTrip.distance_km} km • {formatINR(activeTrip.final_fare || activeTrip.estimated_fare)}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2.5 text-xs text-slate-600">
                    <Clock className="h-4 w-4 text-auto-600 shrink-0" />
                    <span>Matching nearest verified online driver for your ride…</span>
                  </div>
                )}
              </div>

              {/* Actions */}
              <div className="lg:col-span-3 flex flex-wrap lg:flex-col gap-2">
                {(activeTrip.driver_qr_token || activeTrip.vehicle_qr_token || activeTrip.driver?.qr_token) ? (
                  <Link
                    to={`/verify/${encodeURIComponent(
                      activeTrip.driver_qr_token || activeTrip.vehicle_qr_token || activeTrip.driver?.qr_token
                    )}`}
                    className="btn-emerald w-full"
                  >
                    <QrCode className="h-4 w-4" />
                    Verify Driver QR
                  </Link>
                ) : (
                  <Link to="/verify" className="btn-emerald w-full">
                    <QrCode className="h-4 w-4" />
                    Verify Auto QR
                  </Link>
                )}

                {['requested', 'accepted', 'arrived'].includes(activeTrip.status) && (
                  <button
                    type="button"
                    onClick={() => {
                      setCancelReason('Plans changed');
                      setCancelTrip(activeTrip);
                    }}
                    className="btn-secondary w-full text-red-700 border-red-200 hover:bg-red-50"
                  >
                    <XCircle className="h-4 w-4" />
                    Cancel Trip
                  </button>
                )}
              </div>
            </div>
          </section>
        )}

        {/* KPI Row */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Completed Rides"
            value={completedCount}
            sublabel="With digital receipts"
            icon={CheckCircle2}
            tone="emerald"
            onClick={() => navigate('/trips')}
          />
          <StatCard
            label="Authorized Stands"
            value={standsCount || 12}
            sublabel="Prepaid & city points"
            icon={MapPin}
            tone="navy"
            onClick={() => navigate('/stands')}
          />
          <StatCard
            label="Base Auto Fare"
            value={fareRule ? formatINR(fareRule.minimum_fare) : '—'}
            sublabel={fareRule ? `First ${fareRule.base_distance_km} km • v${fareRule.version}` : 'Loading rule…'}
            icon={IndianRupee}
            tone="amber"
            onClick={() => navigate('/fare-calculator')}
          />
          <StatCard
            label="My Grievances"
            value={grievancesCount}
            sublabel="Safety & fare reports"
            icon={AlertTriangle}
            tone="red"
            onClick={() => navigate('/grievances')}
          />
        </section>

        {/* Quick Action Tiles */}
        <section>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-extrabold text-slate-900">Quick Actions</h2>
            <span className="text-xs text-slate-500">Tap any service to get started</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {quickActions.map((action) => {
              const Icon = action.icon;
              return (
                <Tilt3DCard
                  key={action.title}
                  as={Link}
                  to={action.to}
                  maxTilt={4}
                  className="civic-card-3d group flex items-start gap-4 p-4 sm:p-5 transition hover:border-navy-300"
                >
                  <div
                    className={`icon-cube-3d flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${action.tone}`}
                  >
                    <Icon className="h-6 w-6" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-extrabold text-slate-900 group-hover:text-navy-900">
                        {action.title}
                      </h3>
                      {action.badge && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                          {action.badge}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-slate-500 leading-relaxed">{action.desc}</p>
                  </div>
                  <ArrowRight className="h-4 w-4 text-slate-400 group-hover:text-navy-900 group-hover:translate-x-0.5 transition shrink-0 mt-1" />
                </Tilt3DCard>
              );
            })}
          </div>
        </section>

        {/* Current Approved Fare + Recent Trips */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Approved Fare Card */}
          <section className="lg:col-span-5 civic-card-3d p-5 flex flex-col">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-auto-600">
                  Official Tariff
                </p>
                <h2 className="text-lg font-extrabold text-slate-900">Approved Fare Chart</h2>
              </div>
              {fareRule && (
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                  Rule v{fareRule.version}
                </span>
              )}
            </div>

            {fareRule ? (
              <div className="mt-4 space-y-2.5 text-sm flex-1">
                <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 border border-slate-100">
                  <span className="text-slate-600">Minimum Fare ({fareRule.base_distance_km} km)</span>
                  <span className="font-extrabold text-navy-900">{formatINR(fareRule.minimum_fare)}</span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 border border-slate-100">
                  <span className="text-slate-600">Per Extra Kilometre</span>
                  <span className="font-extrabold text-navy-900">{formatINR(fareRule.per_km_rate, 1)} / km</span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 border border-slate-100">
                  <span className="text-slate-600">Waiting Charge</span>
                  <span className="font-semibold text-slate-900">{formatINR(fareRule.waiting_per_min, 1)} / min</span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 border border-slate-100">
                  <span className="text-slate-600">Luggage / Prepaid Fee</span>
                  <span className="font-semibold text-slate-900">
                    {formatINR(fareRule.luggage_fee)} / {formatINR(fareRule.prepaid_fee)}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-amber-50 px-3.5 py-2.5 border border-amber-200">
                  <span className="text-amber-900 text-xs font-semibold">
                    Night Surcharge ({fareRule.night_start_hour}:00 – {fareRule.night_end_hour}:00)
                  </span>
                  <span className="font-extrabold text-amber-900">+{fareRule.night_surcharge_pct}%</span>
                </div>
                <p className="pt-1 text-[11px] text-slate-500">
                  {CITY_BUS_STAND.name} → JNNCE Campus Stand (5.2 km) uses exact server-side tariff calculation.
                </p>
              </div>
            ) : (
              <p className="mt-4 text-xs text-slate-500">Current tariff unavailable right now.</p>
            )}

            <Link to="/fare-calculator" className="btn-secondary mt-4 w-full">
              <Calculator className="h-4 w-4" />
              Estimate Fare &amp; View History
            </Link>
          </section>

          {/* Recent Trips Preview */}
          <section className="lg:col-span-7 civic-card p-5 flex flex-col">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">Recent Trips</h2>
                <p className="text-xs text-slate-500">Your latest prepaid auto bookings</p>
              </div>
              <Link to="/trips" className="inline-flex items-center gap-1 text-xs font-bold text-navy-900 hover:underline">
                View All <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {recentTrips.length === 0 ? (
              <EmptyState
                icon={History}
                title="No trips booked yet"
                description="Book your first standardized prepaid auto ride across Shivamogga in under 30 seconds."
                action={
                  <Link to="/book?preset=cbs-jnnce" className="btn-amber">
                    <Navigation className="h-4 w-4" />
                    Try CBS → JNNCE College (5.2 km)
                  </Link>
                }
              />
            ) : (
              <div className="divide-y divide-slate-100">
                {recentTrips.map((trip) => (
                  <div
                    key={trip.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-navy-900">{trip.trip_ref}</span>
                        <StatusBadge status={trip.status} />
                        {(trip.over_limit_flag ||
                          Number(trip.distance_km || 0) > Number(trip.max_distance_km ?? 10)) && (
                          <span className="rounded-full bg-red-100 border border-red-300 px-2 py-0.5 text-[10px] font-extrabold text-red-800 inline-flex items-center gap-1">
                            <AlertTriangle className="h-3 w-3" />
                            &gt;{trip.max_distance_km ?? 10} km •{' '}
                            {formatINR(trip.over_distance_fine || 500)} Fine
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-sm font-semibold text-slate-900 truncate">
                        {trip.pickup_name} → {trip.drop_name}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {formatDateTime(trip.requested_at)}
                        {trip.vehicle_reg_number ? ` • ${trip.vehicle_reg_number}` : ''}
                        {trip.distance_km ? ` • ${trip.distance_km} km` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-base font-extrabold text-slate-900 tabular-nums">
                        {formatINR(trip.final_fare || trip.estimated_fare)}
                      </span>
                      <Link
                        to="/trips"
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Details
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Cancel Trip Modal */}
      <Modal
        open={Boolean(cancelTrip)}
        onClose={() => setCancelTrip(null)}
        title="Cancel Prepaid Trip"
        subtitle={cancelTrip ? `Ref: ${cancelTrip.trip_ref}` : ''}
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setCancelTrip(null)} className="btn-secondary">
              Keep Trip
            </button>
            <button
              type="button"
              onClick={handleConfirmCancel}
              disabled={cancelling}
              className="btn-danger"
            >
              {cancelling ? 'Cancelling…' : 'Confirm Cancel'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            Are you sure you want to cancel your ride from{' '}
            <strong className="text-slate-900">{cancelTrip?.pickup_name}</strong> to{' '}
            <strong className="text-slate-900">{cancelTrip?.drop_name}</strong>?
          </p>
          <div>
            <label className="label-text">Reason (Optional)</label>
            <input
              type="text"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              className="input-field"
              placeholder="e.g., Plans changed, wait time too long"
            />
          </div>
        </div>
      </Modal>
    </Layout>
  );
}
