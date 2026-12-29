import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Power,
  AlertTriangle,
  Car,
  IndianRupee,
  Star,
  CheckCircle2,
  XCircle,
  Play,
  Flag,
  QrCode,
  RefreshCw,
  Wrench,
  FileBadge2,
  Clock,
  Navigation,
  ShieldAlert,
} from 'lucide-react';
import Layout from '../../components/Layout';
import StatusBadge from '../../components/StatusBadge';
import StatCard from '../../components/StatCard';
import Modal from '../../components/Modal';
import EmptyState from '../../components/EmptyState';
import LoadingSpinner from '../../components/LoadingSpinner';
import Tilt3DCard from '../../components/Tilt3DCard';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useLiveEvents } from '../../lib/ws';
import { useToast } from '../../lib/toast';
import { cn, daysUntil, formatDate, formatDateTime, formatINR } from '../../lib/format';

export default function DriverDashboard() {
  const { setDriver, setVehicle } = useAuth();
  const toast = useToast();

  const [profile, setProfile] = useState(null);
  const [requests, setRequests] = useState([]);
  const [stands, setStands] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(false);

  // Reject modal
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('Unable to reach pickup in time');
  const [processingTripId, setProcessingTripId] = useState(null);

  // Complete modal
  const [completeTarget, setCompleteTarget] = useState(null);
  const [actualWaitMins, setActualWaitMins] = useState(0);
  const [completeNotes, setCompleteNotes] = useState('');

  // Issue report modal
  const [issueOpen, setIssueOpen] = useState(false);
  const [issueType, setIssueType] = useState('stand_congestion');
  const [issueDesc, setIssueDesc] = useState('');
  const [issueStandId, setIssueStandId] = useState('');
  const [submittingIssue, setSubmittingIssue] = useState(false);

  // Renewal request modal
  const [renewOpen, setRenewOpen] = useState(false);
  const [renewNotes, setRenewNotes] = useState('');
  const [submittingRenew, setSubmittingRenew] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [meRes, reqRes, standsRes] = await Promise.allSettled([
        api.get('/api/driver/me'),
        api.get('/api/driver/requests'),
        api.get('/api/stands'),
      ]);

      if (meRes.status === 'fulfilled' && meRes.value) {
        setProfile(meRes.value);
        if (meRes.value.driver) setDriver(meRes.value.driver);
        if (meRes.value.vehicle) setVehicle(meRes.value.vehicle);
        if (meRes.value.driver?.home_stand_id && !issueStandId) {
          setIssueStandId(String(meRes.value.driver.home_stand_id));
        }
      }
      if (reqRes.status === 'fulfilled') {
        const list = Array.isArray(reqRes.value)
          ? reqRes.value
          : reqRes.value?.requests || reqRes.value?.trips || reqRes.value?.items || [];
        setRequests(list);
      }
      if (standsRes.status === 'fulfilled') {
        const list = Array.isArray(standsRes.value)
          ? standsRes.value
          : standsRes.value?.stands || standsRes.value?.items || [];
        setStands(list);
      }
    } finally {
      setLoading(false);
    }
  }, [setDriver, setVehicle, issueStandId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useLiveEvents(
    useCallback(
      (evt) => {
        if (['booking_created', 'trip_updated', 'driver_status'].includes(evt?.type)) {
          loadData();
          if (evt?.type === 'booking_created') {
            toast.info('New prepaid booking request received!');
          }
        }
      },
      [loadData, toast]
    ),
    true
  );

  const drv = profile?.driver || profile;
  const veh = profile?.vehicle || null;
  const stats = profile?.stats || {};
  const isOnline = Boolean(drv?.is_online);
  const regStatus = drv?.registration_status || 'pending';

  // Build compliance expiry alerts client-side + include backend alerts
  const alerts = useMemo(() => {
    const items = [];
    if (Array.isArray(profile?.alerts)) {
      profile.alerts.forEach((a) => {
        items.push(
          typeof a === 'string'
            ? { label: a, severity: 'warning' }
            : { label: a.message || a.title || JSON.stringify(a), severity: a.severity || 'warning' }
        );
      });
    }
    const checks = [
      { name: 'Driving Licence', date: drv?.license_expiry },
      { name: 'Auto Permit', date: veh?.permit_expiry || profile?.permit?.valid_until },
      { name: 'Vehicle Insurance', date: veh?.insurance_expiry },
      { name: 'Fitness Certificate (FC)', date: veh?.fc_expiry },
    ];
    checks.forEach(({ name, date }) => {
      if (!date) return;
      const d = daysUntil(date);
      if (d !== null && d < 0) {
        const msg = `${name} expired ${Math.abs(d)} days ago (${formatDate(date)})`;
        if (!items.some((x) => x.label.includes(name))) {
          items.push({ label: msg, severity: 'critical' });
        }
      } else if (d !== null && d <= 30) {
        const msg = `${name} expires in ${d} days (${formatDate(date)})`;
        if (!items.some((x) => x.label.includes(name))) {
          items.push({ label: msg, severity: 'warning' });
        }
      }
    });
    return items;
  }, [profile, drv, veh]);

  const incomingRequests = useMemo(
    () => requests.filter((t) => t.status === 'requested'),
    [requests]
  );

  const activeTrips = useMemo(
    () => requests.filter((t) => ['accepted', 'arrived', 'in_progress'].includes(t.status)),
    [requests]
  );

  const handleToggleOnline = async () => {
    if (regStatus !== 'active') {
      toast.warning(`Cannot go online while account status is "${regStatus}".`);
      return;
    }
    setToggling(true);
    try {
      await api.patch('/api/driver/availability', {
        is_online: !isOnline,
        current_stand_id: drv?.current_stand_id || drv?.home_stand_id || undefined,
      });
      toast.success(!isOnline ? 'You are now ONLINE for bookings!' : 'You are now OFFLINE.');
      await loadData();
    } catch (err) {
      toast.error(err.message || 'Could not update availability.');
    } finally {
      setToggling(false);
    }
  };

  const handleAccept = async (trip) => {
    setProcessingTripId(trip.id);
    try {
      await api.post(`/api/trips/${trip.id}/accept`);
      toast.success(`Accepted trip ${trip.trip_ref}!`);
      loadData();
    } catch (err) {
      toast.error(err.message || 'Failed to accept trip.');
    } finally {
      setProcessingTripId(null);
    }
  };

  const handleReject = async () => {
    if (!rejectTarget) return;
    setProcessingTripId(rejectTarget.id);
    try {
      await api.post(`/api/trips/${rejectTarget.id}/reject`, {
        reason: rejectReason.trim() || 'Driver unavailable',
      });
      toast.info(`Trip ${rejectTarget.trip_ref} rejected & reassigned if possible.`);
      setRejectTarget(null);
      loadData();
    } catch (err) {
      toast.error(err.message || 'Failed to reject trip.');
    } finally {
      setProcessingTripId(null);
    }
  };

  const handleStart = async (trip) => {
    setProcessingTripId(trip.id);
    try {
      await api.post(`/api/trips/${trip.id}/start`);
      toast.success(`Trip ${trip.trip_ref} started!`);
      loadData();
    } catch (err) {
      toast.error(err.message || 'Failed to start trip.');
    } finally {
      setProcessingTripId(null);
    }
  };

  const handleComplete = async () => {
    if (!completeTarget) return;
    setProcessingTripId(completeTarget.id);
    try {
      const res = await api.post(`/api/trips/${completeTarget.id}/complete`, {
        actual_wait_minutes: Number(actualWaitMins) || 0,
        notes: completeNotes.trim() || undefined,
      });
      const autoViolation = res?.auto_violation || res?.violation;
      const flagged =
        Boolean(autoViolation) ||
        Boolean(res?.over_limit_flag) ||
        Boolean(res?.trip?.over_limit_flag);
      if (flagged) {
        const fineAmt = autoViolation?.fine_amount ?? res?.over_distance_fine ?? 500;
        toast.warning(
          `Trip ${completeTarget.trip_ref} completed, but exceeded 10 km limit! Traffic Police over-distance fine record (${formatINR(fineAmt)}) was automatically created.`
        );
      } else {
        toast.success(`Trip ${completeTarget.trip_ref} completed & receipt locked!`);
      }
      setCompleteTarget(null);
      loadData();
    } catch (err) {
      toast.error(err.message || 'Failed to complete trip.');
    } finally {
      setProcessingTripId(null);
    }
  };

  const handleSubmitIssue = async (e) => {
    e.preventDefault();
    if (!issueDesc.trim()) return;
    setSubmittingIssue(true);
    try {
      await api.post('/api/driver/issues', {
        issue_type: issueType,
        description: issueDesc.trim(),
        stand_id: issueStandId ? Number(issueStandId) : undefined,
      });
      toast.success('Operational issue reported to Shivamogga Traffic Police.');
      setIssueOpen(false);
      setIssueDesc('');
    } catch (err) {
      toast.error(err.message || 'Could not report issue.');
    } finally {
      setSubmittingIssue(false);
    }
  };

  const handleRenewRequest = async (e) => {
    e.preventDefault();
    setSubmittingRenew(true);
    try {
      await api.post('/api/driver/renew-request', {
        notes: renewNotes.trim() || 'Requesting permit / registration renewal verification.',
      });
      toast.success('Renewal request submitted to Traffic Police!');
      setRenewOpen(false);
      setRenewNotes('');
    } catch (err) {
      toast.error(err.message || 'Could not submit renewal request.');
    } finally {
      setSubmittingRenew(false);
    }
  };

  if (loading) {
    return (
      <Layout title="Driver Dashboard">
        <LoadingSpinner fullPage label="Loading your driver command hub…" />
      </Layout>
    );
  }

  return (
    <Layout title="Driver Dashboard">
      <div className="space-y-6">
        {/* Status Banner + Online/Offline Toggle */}
        <section
          className={cn(
            'relative overflow-hidden rounded-3xl p-6 text-white shadow-elevated transition',
            regStatus === 'suspended' || regStatus === 'expired'
              ? 'bg-gradient-to-br from-red-900 via-red-800 to-navy-950'
              : regStatus === 'pending'
                ? 'bg-gradient-to-br from-amber-900 via-amber-800 to-navy-950'
                : 'hero-mesh-3d'
          )}
        >
          <div
            className={cn(
              'float-slow pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full blur-2xl',
              isOnline ? 'bg-emerald-400/25' : 'bg-auto-500/20'
            )}
          />
          <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={regStatus} className="bg-white/95" />
                {drv?.driver_code && (
                  <span className="rounded-full bg-white/15 px-2.5 py-0.5 font-mono text-xs font-bold text-auto-300">
                    {drv.driver_code}
                  </span>
                )}
                {veh?.vehicle_reg_number && (
                  <span className="rounded-md bg-auto-400 px-2 py-0.5 font-mono text-xs font-black text-navy-950">
                    {veh.vehicle_reg_number}
                  </span>
                )}
              </div>
              <h1 className="text-2xl sm:text-3xl font-extrabold">
                {drv?.full_name || profile?.user?.full_name || 'Auto Driver'}
              </h1>
              <p className="text-xs sm:text-sm text-slate-200">
                Home Stand: <strong>{drv?.home_stand_name || 'Shivamogga City'}</strong> • Permit:{' '}
                <strong>{veh?.permit_number || 'Pending'}</strong>
              </p>
            </div>

            <Tilt3DCard maxTilt={3.5} className="rounded-2xl bg-white/10 border border-white/15 p-2 backdrop-blur-sm flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={handleToggleOnline}
                disabled={toggling || regStatus !== 'active'}
                className={cn(
                  'inline-flex items-center gap-2.5 rounded-xl px-5 py-3 text-sm font-extrabold shadow-lg transition disabled:opacity-50',
                  isOnline
                    ? 'bg-emerald-500 text-white hover:bg-emerald-600'
                    : 'bg-white text-navy-900 hover:bg-slate-100'
                )}
              >
                <Power className="h-5 w-5" />
                {toggling ? 'Updating…' : isOnline ? 'ONLINE • Taking Rides' : 'OFFLINE • Go Online'}
              </button>

              <Link
                to="/driver/qr"
                className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-4 py-3 text-sm font-bold text-white hover:bg-white/20 transition"
              >
                <QrCode className="h-4 w-4" />
                My QR ID
              </Link>
            </Tilt3DCard>
          </div>
        </section>

        {/* Compliance Rule Strip: 10 km Limit & ₹500 Fine */}
        <section className="rounded-2xl border border-red-200 bg-red-50/90 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-red-900">
          <div className="flex items-center gap-2 font-bold">
            <ShieldAlert className="h-4 w-4 text-red-600 shrink-0" />
            <span>
              Max Authorized Auto Distance: <strong>10 km</strong> • Over-distance fine:{' '}
              <strong>₹500</strong> (auto-recorded on completion)
            </span>
          </div>
          <span className="rounded-full bg-white border border-red-300 px-2.5 py-0.5 text-[10px] font-extrabold text-red-800 uppercase tracking-wide">
            Active Permit Rule
          </span>
        </section>

        {/* Compliance & Expiry Alerts Banner */}
        {alerts.length > 0 && (
          <section className="rounded-2xl border-2 border-amber-300 bg-amber-50 p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-amber-900 font-extrabold text-sm">
                <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0" />
                Compliance &amp; Expiry Alerts ({alerts.length})
              </div>
              <button
                type="button"
                onClick={() => setRenewOpen(true)}
                className="rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700 transition inline-flex items-center gap-1.5"
              >
                <FileBadge2 className="h-3.5 w-3.5" />
                Request Renewal
              </button>
            </div>
            <ul className="space-y-1 text-xs text-amber-900">
              {alerts.map((a, idx) => (
                <li key={idx} className="flex items-center gap-2">
                  <ShieldAlert
                    className={cn(
                      'h-3.5 w-3.5 shrink-0',
                      a.severity === 'critical' ? 'text-red-600' : 'text-amber-600'
                    )}
                  />
                  <span className={a.severity === 'critical' ? 'font-bold text-red-800' : ''}>
                    {a.label}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* KPI Stat Row */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label={stats.today_trips !== undefined ? "Today's Trips" : 'Active Queue'}
            value={stats.today_trips ?? stats.active_requests ?? 0}
            sublabel={stats.today_trips !== undefined ? 'Prepaid rides today' : 'Requested / in progress'}
            icon={Navigation}
            tone="sky"
          />
          <StatCard
            label="Total Completed"
            value={stats.completed_trips ?? stats.total_trips ?? 0}
            sublabel="Lifetime verified rides"
            icon={CheckCircle2}
            tone="emerald"
          />
          <StatCard
            label="Total Earnings"
            value={formatINR(stats.total_earnings ?? stats.earnings ?? 0)}
            sublabel={stats.today_earnings ? `Today: ${formatINR(stats.today_earnings)}` : 'Standardized fares'}
            icon={IndianRupee}
            tone="amber"
          />
          <StatCard
            label="Passenger Rating"
            value={Number(drv?.rating_avg ?? stats.rating_avg ?? 4.5).toFixed(1)}
            sublabel={`${drv?.rating_count ?? stats.rating_count ?? 0} ratings`}
            icon={Star}
            tone="navy"
          />
        </section>

        {/* Incoming Requests + Active Trip Controls */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Incoming Booking Requests Queue */}
          <section className="lg:col-span-7 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-slate-900 flex items-center gap-2">
                Incoming Requests
                <span className="rounded-full bg-auto-500 px-2 py-0.5 text-xs font-extrabold text-navy-950">
                  {incomingRequests.length}
                </span>
              </h2>
              <button type="button" onClick={loadData} className="btn-secondary py-1.5 px-3 text-xs">
                <RefreshCw className="h-3.5 w-3.5" />
                Refresh
              </button>
            </div>

            {incomingRequests.length === 0 ? (
              <EmptyState
                icon={Clock}
                title={isOnline ? 'No pending requests right now' : 'You are currently offline'}
                description={
                  isOnline
                    ? 'New prepaid booking requests appear here live in real time via WebSocket.'
                    : 'Toggle ONLINE above to receive nearby prepaid auto requests.'
                }
              />
            ) : (
              incomingRequests.map((trip) => (
                <div
                  key={trip.id}
                  className="civic-card p-5 border-2 border-auto-400 bg-amber-50/30 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-extrabold text-navy-900 bg-white px-2 py-0.5 rounded border border-amber-200">
                        {trip.trip_ref}
                      </span>
                      <StatusBadge status={trip.status} />
                      {(trip.over_limit_flag ||
                        Number(trip.distance_km || 0) > Number(trip.max_distance_km ?? 10)) && (
                        <span className="rounded-full bg-red-600 px-2.5 py-0.5 text-[10px] font-black text-white uppercase tracking-wide inline-flex items-center gap-1">
                          <AlertTriangle className="h-3 w-3" />
                          &gt;{trip.max_distance_km ?? 10} KM • {formatINR(trip.over_distance_fine || 500)} FINE
                        </span>
                      )}
                    </div>
                    <span className="text-xl font-extrabold text-navy-900">
                      {formatINR(trip.estimated_fare || trip.final_fare)}
                    </span>
                  </div>

                  <div className="text-sm font-bold text-slate-900">
                    {trip.pickup_name} → {trip.drop_name}
                  </div>
                  <p className="text-xs text-slate-600">
                    {trip.distance_km} km • ~{trip.est_duration_min} min • Passenger:{' '}
                    <strong>{trip.passenger_name || 'Citizen'}</strong> •{' '}
                    {formatDateTime(trip.requested_at)}
                  </p>

                  <div className="flex gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={processingTripId === trip.id}
                      onClick={() => handleAccept(trip)}
                      className="btn-emerald flex-1"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Accept Ride
                    </button>
                    <button
                      type="button"
                      disabled={processingTripId === trip.id}
                      onClick={() => {
                        setRejectReason('Unable to reach pickup in time');
                        setRejectTarget(trip);
                      }}
                      className="btn-danger flex-1"
                    >
                      <XCircle className="h-4 w-4" />
                      Reject
                    </button>
                  </div>
                </div>
              ))
            )}
          </section>

          {/* Active Trip Controls + Operations */}
          <section className="lg:col-span-5 space-y-4">
            <h2 className="text-lg font-extrabold text-slate-900">Active Trip Controls</h2>

            {activeTrips.length === 0 ? (
              <div className="civic-card p-5 text-center text-xs text-slate-500">
                <Car className="mx-auto h-7 w-7 text-slate-300 mb-2" />
                No trip currently in progress. Accept a request to start.
              </div>
            ) : (
              activeTrips.map((trip) => (
                <Tilt3DCard key={trip.id} maxTilt={3.5} className="civic-card-3d p-5 border-2 border-sky-400 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="icon-cube-3d inline-flex h-8 w-8 items-center justify-center rounded-xl bg-sky-600 text-white">
                        <Car className="h-4 w-4" />
                      </span>
                      <span className="font-mono text-xs font-extrabold text-navy-900">
                        {trip.trip_ref}
                      </span>
                      {(trip.over_limit_flag ||
                        Number(trip.distance_km || 0) > Number(trip.max_distance_km ?? 10)) && (
                        <span className="rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-black text-white uppercase tracking-wide inline-flex items-center gap-1">
                          <AlertTriangle className="h-3 w-3" />
                          &gt;{trip.max_distance_km ?? 10} KM • {formatINR(trip.over_distance_fine || 500)} FINE
                        </span>
                      )}
                    </div>
                    <StatusBadge status={trip.status} />
                  </div>
                  <p className="text-sm font-extrabold text-slate-900">
                    {trip.pickup_name} → {trip.drop_name}
                  </p>
                  <p className="text-xs text-slate-500">
                    {trip.distance_km} km • Official Fare:{' '}
                    <strong className="text-navy-900">
                      {formatINR(trip.final_fare || trip.estimated_fare)}
                    </strong>
                  </p>

                  {['accepted', 'arrived'].includes(trip.status) && (
                    <button
                      type="button"
                      disabled={processingTripId === trip.id}
                      onClick={() => handleStart(trip)}
                      className="btn-primary w-full"
                    >
                      <Play className="h-4 w-4" />
                      Start Trip Now
                    </button>
                  )}

                  {trip.status === 'in_progress' && (
                    <button
                      type="button"
                      disabled={processingTripId === trip.id}
                      onClick={() => {
                        setActualWaitMins(trip.wait_minutes || 0);
                        setCompleteNotes('');
                        setCompleteTarget(trip);
                      }}
                      className="btn-emerald w-full"
                    >
                      <Flag className="h-4 w-4" />
                      Complete Trip &amp; Lock Receipt
                    </button>
                  )}
                </Tilt3DCard>
              ))
            )}

            {/* Quick Driver Utilities */}
            <div className="civic-card-3d p-5 space-y-2.5">
              <h3 className="text-sm font-extrabold text-slate-900">Driver Utilities</h3>
              <button
                type="button"
                onClick={() => setIssueOpen(true)}
                className="btn-secondary w-full justify-start"
              >
                <span className="icon-cube-3d inline-flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500 text-navy-950">
                  <Wrench className="h-3.5 w-3.5" />
                </span>
                Report Operational Issue to Police
              </button>
              <button
                type="button"
                onClick={() => setRenewOpen(true)}
                className="btn-secondary w-full justify-start"
              >
                <span className="icon-cube-3d inline-flex h-7 w-7 items-center justify-center rounded-lg bg-navy-900 text-white">
                  <FileBadge2 className="h-3.5 w-3.5" />
                </span>
                Request Permit / Licence Renewal
              </button>
              <Link to="/driver/trips" className="btn-secondary w-full justify-start">
                <span className="icon-cube-3d inline-flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-600 text-white">
                  <IndianRupee className="h-3.5 w-3.5" />
                </span>
                View All Trips &amp; Earnings
              </Link>
            </div>
          </section>
        </div>
      </div>

      {/* Reject Modal */}
      <Modal
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="Reject Booking Request"
        subtitle={rejectTarget?.trip_ref}
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setRejectTarget(null)} className="btn-secondary">
              Cancel
            </button>
            <button type="button" onClick={handleReject} className="btn-danger">
              Confirm Reject
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <p className="text-xs text-slate-600">
            The system will attempt to auto-reassign this booking to the next eligible online
            driver.
          </p>
          <div>
            <label className="label-text">Reason</label>
            <input
              type="text"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="input-field"
            />
          </div>
        </div>
      </Modal>

      {/* Complete Trip Modal */}
      <Modal
        open={Boolean(completeTarget)}
        onClose={() => setCompleteTarget(null)}
        title="Complete Trip & Lock Receipt"
        subtitle={completeTarget?.trip_ref}
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setCompleteTarget(null)} className="btn-secondary">
              Cancel
            </button>
            <button type="button" onClick={handleComplete} className="btn-emerald">
              Complete Trip
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div>
            <label className="label-text">Actual Waiting Minutes</label>
            <input
              type="number"
              min="0"
              max="240"
              value={actualWaitMins}
              onChange={(e) => setActualWaitMins(e.target.value)}
              className="input-field"
            />
          </div>
          <div>
            <label className="label-text">Trip Notes (Optional)</label>
            <input
              type="text"
              value={completeNotes}
              onChange={(e) => setCompleteNotes(e.target.value)}
              className="input-field"
              placeholder="e.g., Dropped safely at main gate"
            />
          </div>
        </div>
      </Modal>

      {/* Operational Issue Modal */}
      <Modal
        open={issueOpen}
        onClose={() => setIssueOpen(false)}
        title="Report Operational Issue"
        subtitle="Alerts Shivamogga Traffic Police control room"
        size="md"
        footer={
          <>
            <button type="button" onClick={() => setIssueOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button
              type="submit"
              form="driver-issue-form"
              disabled={submittingIssue}
              className="btn-primary"
            >
              {submittingIssue ? 'Submitting…' : 'Send Report'}
            </button>
          </>
        }
      >
        <form id="driver-issue-form" onSubmit={handleSubmitIssue} className="space-y-4">
          <div>
            <label className="label-text">Issue Type</label>
            <select
              value={issueType}
              onChange={(e) => setIssueType(e.target.value)}
              className="input-field"
            >
              <option value="stand_congestion">Stand Congestion / Parking Issue</option>
              <option value="unauthorised_auto">Unauthorised Auto Operating</option>
              <option value="meter_issue">Meter / Tariff Clarification</option>
              <option value="road_block">Road Block / Diversion</option>
              <option value="safety_concern">Passenger / Safety Incident</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div>
            <label className="label-text">Auto Stand</label>
            <select
              value={issueStandId}
              onChange={(e) => setIssueStandId(e.target.value)}
              className="input-field"
            >
              <option value="">General / Not stand-specific</option>
              {stands.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.area})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label-text">Description *</label>
            <textarea
              rows={3}
              required
              value={issueDesc}
              onChange={(e) => setIssueDesc(e.target.value)}
              className="input-field"
              placeholder="Describe the issue clearly for traffic police officers…"
            />
          </div>
        </form>
      </Modal>

      {/* Permit Renewal Modal */}
      <Modal
        open={renewOpen}
        onClose={() => setRenewOpen(false)}
        title="Request Permit / Licence Renewal"
        subtitle="Creates a renewal review task for Traffic Police"
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setRenewOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button
              type="submit"
              form="driver-renew-form"
              disabled={submittingRenew}
              className="btn-amber"
            >
              {submittingRenew ? 'Sending…' : 'Submit Renewal Request'}
            </button>
          </>
        }
      >
        <form id="driver-renew-form" onSubmit={handleRenewRequest} className="space-y-3">
          <p className="text-xs text-slate-600">
            Notify Shivamogga Traffic Police that your renewed documents are ready for
            verification.
          </p>
          <div>
            <label className="label-text">Notes for Officer</label>
            <textarea
              rows={3}
              value={renewNotes}
              onChange={(e) => setRenewNotes(e.target.value)}
              className="input-field"
              placeholder="e.g., Renewed insurance & permit copy submitted at RTO booth."
            />
          </div>
        </form>
      </Modal>
    </Layout>
  );
}
