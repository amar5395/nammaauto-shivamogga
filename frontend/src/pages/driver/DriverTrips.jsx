import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  History,
  IndianRupee,
  CheckCircle2,
  Play,
  Flag,
  Download,
  Search,
  Clock,
  Navigation,
  AlertTriangle,
} from 'lucide-react';
import Layout from '../../components/Layout';
import StatusBadge from '../../components/StatusBadge';
import StatCard from '../../components/StatCard';
import Modal from '../../components/Modal';
import EmptyState from '../../components/EmptyState';
import LoadingSpinner from '../../components/LoadingSpinner';
import { api } from '../../lib/api';
import { useLiveEvents } from '../../lib/ws';
import { useToast } from '../../lib/toast';
import { cn, formatDateTime, formatINR } from '../../lib/format';

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'requested', label: 'Requested' },
  { id: 'accepted', label: 'Accepted' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'completed', label: 'Completed' },
  { id: 'cancelled', label: 'Cancelled' },
];

export default function DriverTrips() {
  const toast = useToast();
  const [trips, setTrips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');

  // Start / Complete modals
  const [startTarget, setStartTarget] = useState(null);
  const [completeTarget, setCompleteTarget] = useState(null);
  const [actualWaitMins, setActualWaitMins] = useState(0);
  const [completeNotes, setCompleteNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const loadTrips = useCallback(async () => {
    try {
      const data = await api.get('/api/trips');
      const list = Array.isArray(data) ? data : data?.trips || data?.items || [];
      setTrips(list);
    } catch (err) {
      toast.error(err.message || 'Could not load driver trips.');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadTrips();
  }, [loadTrips]);

  useLiveEvents(
    useCallback(
      (evt) => {
        if (evt?.type === 'trip_updated' || evt?.type === 'booking_created') {
          loadTrips();
        }
      },
      [loadTrips]
    ),
    true
  );

  const completedTrips = useMemo(
    () => trips.filter((t) => t.status === 'completed'),
    [trips]
  );

  const totalEarnings = useMemo(
    () => completedTrips.reduce((sum, t) => sum + Number(t.final_fare || t.estimated_fare || 0), 0),
    [completedTrips]
  );

  const totalDistance = useMemo(
    () => completedTrips.reduce((sum, t) => sum + Number(t.distance_km || 0), 0),
    [completedTrips]
  );

  const filteredTrips = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trips.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        String(t.trip_ref || '').toLowerCase().includes(q) ||
        String(t.pickup_name || '').toLowerCase().includes(q) ||
        String(t.drop_name || '').toLowerCase().includes(q) ||
        String(t.passenger_name || '').toLowerCase().includes(q)
      );
    });
  }, [trips, statusFilter, search]);

  const confirmStart = async () => {
    if (!startTarget) return;
    setBusy(true);
    try {
      await api.post(`/api/trips/${startTarget.id}/start`);
      toast.success(`Trip ${startTarget.trip_ref} started!`);
      setStartTarget(null);
      loadTrips();
    } catch (err) {
      toast.error(err.message || 'Could not start trip.');
    } finally {
      setBusy(false);
    }
  };

  const confirmComplete = async () => {
    if (!completeTarget) return;
    setBusy(true);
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
          `Trip ${completeTarget.trip_ref} completed — exceeded 10 km limit! Traffic Police over-distance fine (${formatINR(fineAmt)}) auto-recorded.`
        );
      } else {
        toast.success(`Trip ${completeTarget.trip_ref} completed! Fare receipt locked.`);
      }
      setCompleteTarget(null);
      loadTrips();
    } catch (err) {
      toast.error(err.message || 'Could not complete trip.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadPdf = async (trip) => {
    try {
      await api.download(`/api/trips/${trip.id}/receipt.pdf`, `${trip.trip_ref}-receipt.pdf`);
    } catch (err) {
      toast.error(err.message || 'PDF download failed.');
    }
  };

  return (
    <Layout title="My Trips & Earnings">
      <div className="space-y-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-auto-600">
            Driver Ledger
          </p>
          <h1 className="text-2xl font-extrabold text-slate-900">Trips &amp; Earnings History</h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage active rides, review trip-wise standardized fare breakdowns, and track your
            verified earnings.
          </p>
        </div>

        {/* Compliance Rule Strip */}
        <div className="rounded-2xl border border-red-200 bg-red-50/90 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-red-900">
          <span className="inline-flex items-center gap-2 font-bold">
            <AlertTriangle className="h-4 w-4 text-red-600 shrink-0" />
            Max Authorized Auto Distance: <strong>10 km</strong> • Over-distance fine:{' '}
            <strong>₹500</strong> (auto-recorded on completion)
          </span>
          <span className="rounded-full bg-white border border-red-300 px-2.5 py-0.5 text-[10px] font-extrabold text-red-800 uppercase">
            Traffic Police Rule
          </span>
        </div>

        {/* Earnings Summary */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <StatCard
            label="Total Verified Earnings"
            value={formatINR(totalEarnings)}
            sublabel="Across completed trips"
            icon={IndianRupee}
            tone="emerald"
          />
          <StatCard
            label="Completed Rides"
            value={completedTrips.length}
            sublabel={`${trips.length} total assigned`}
            icon={CheckCircle2}
            tone="navy"
          />
          <StatCard
            label="Total Distance Driven"
            value={`${totalDistance.toFixed(1)} km`}
            sublabel="Standardized tariff distance"
            icon={Navigation}
            tone="amber"
          />
        </div>

        {/* Filters */}
        <div className="civic-card p-4 space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={cn(
                  'rounded-xl px-3 py-1.5 text-xs font-semibold transition',
                  statusFilter === f.id
                    ? 'bg-navy-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search trip ref, pickup, drop, or passenger…"
              className="input-field pl-9"
            />
          </div>
        </div>

        {/* Table */}
        {loading ? (
          <LoadingSpinner label="Loading trip records…" />
        ) : filteredTrips.length === 0 ? (
          <EmptyState
            icon={History}
            title="No trips found"
            description="No rides match the selected status filter."
          />
        ) : (
          <div className="civic-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-[10px] uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Trip Ref</th>
                    <th className="px-4 py-3">Route</th>
                    <th className="px-4 py-3">Fare Breakdown</th>
                    <th className="px-4 py-3">Total</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTrips.map((trip) => (
                    <tr key={trip.id} className="hover:bg-slate-50/70 align-top">
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <p className="font-mono font-extrabold text-navy-900">{trip.trip_ref}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {formatDateTime(trip.requested_at)}
                        </p>
                        {(trip.over_limit_flag ||
                          Number(trip.distance_km || 0) > Number(trip.max_distance_km ?? 10)) && (
                          <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-[9px] font-black text-white uppercase tracking-wide">
                            <AlertTriangle className="h-2.5 w-2.5" />
                            &gt;{trip.max_distance_km ?? 10} KM • {formatINR(trip.over_distance_fine || 500)} FINE
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 min-w-[200px]">
                        <p className="font-bold text-slate-900">
                          {trip.pickup_name} → {trip.drop_name}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {trip.distance_km} km • Passenger: {trip.passenger_name || 'Citizen'}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-[11px] text-slate-600">
                        <div>Base: {formatINR(trip.base_fare)}</div>
                        <div>Dist: {formatINR(trip.distance_charge)}</div>
                        {Number(trip.waiting_charge || 0) > 0 && (
                          <div>Wait: {formatINR(trip.waiting_charge)}</div>
                        )}
                        {Number(trip.night_surcharge || 0) > 0 && (
                          <div className="text-amber-700 font-semibold">
                            Night: +{formatINR(trip.night_surcharge)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span className="text-sm font-extrabold text-navy-900 tabular-nums">
                          {formatINR(trip.final_fare || trip.estimated_fare)}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <StatusBadge status={trip.status} />
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-right">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {['accepted', 'arrived'].includes(trip.status) && (
                            <button
                              type="button"
                              onClick={() => setStartTarget(trip)}
                              className="btn-primary py-1.5 px-2.5 text-[11px]"
                            >
                              <Play className="h-3 w-3" />
                              Start
                            </button>
                          )}
                          {trip.status === 'in_progress' && (
                            <button
                              type="button"
                              onClick={() => {
                                setActualWaitMins(trip.wait_minutes || 0);
                                setCompleteNotes('');
                                setCompleteTarget(trip);
                              }}
                              className="btn-emerald py-1.5 px-2.5 text-[11px]"
                            >
                              <Flag className="h-3 w-3" />
                              Complete
                            </button>
                          )}
                          {trip.status === 'completed' && (
                            <button
                              type="button"
                              onClick={() => handleDownloadPdf(trip)}
                              className="btn-secondary py-1.5 px-2.5 text-[11px]"
                            >
                              <Download className="h-3 w-3" />
                              PDF
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Start Trip Modal */}
      <Modal
        open={Boolean(startTarget)}
        onClose={() => setStartTarget(null)}
        title="Start Trip"
        subtitle={startTarget?.trip_ref}
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setStartTarget(null)} className="btn-secondary">
              Cancel
            </button>
            <button type="button" onClick={confirmStart} disabled={busy} className="btn-primary">
              {busy ? 'Starting…' : 'Confirm Start'}
            </button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          Confirm that the passenger has boarded at{' '}
          <strong className="text-slate-900">{startTarget?.pickup_name}</strong> for drop at{' '}
          <strong className="text-slate-900">{startTarget?.drop_name}</strong>.
        </p>
      </Modal>

      {/* Complete Trip Modal */}
      <Modal
        open={Boolean(completeTarget)}
        onClose={() => setCompleteTarget(null)}
        title="Complete Trip"
        subtitle={completeTarget?.trip_ref}
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setCompleteTarget(null)} className="btn-secondary">
              Cancel
            </button>
            <button
              type="button"
              onClick={confirmComplete}
              disabled={busy}
              className="btn-emerald"
            >
              {busy ? 'Completing…' : 'Complete & Lock Fare'}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600">
            Estimated Fare:{' '}
            <strong className="text-navy-900">
              {formatINR(completeTarget?.estimated_fare || completeTarget?.final_fare)}
            </strong>
          </div>
          <div>
            <label className="label-text flex items-center gap-1">
              <Clock className="h-3 w-3" />
              Actual Waiting Minutes
            </label>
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
            <label className="label-text">Completion Notes (Optional)</label>
            <input
              type="text"
              value={completeNotes}
              onChange={(e) => setCompleteNotes(e.target.value)}
              className="input-field"
              placeholder="e.g., Reached safely"
            />
          </div>
        </div>
      </Modal>
    </Layout>
  );
}
