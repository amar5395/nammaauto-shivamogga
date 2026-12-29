import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  History,
  FileText,
  Download,
  QrCode,
  Star,
  XCircle,
  Search,
  Navigation,
  AlertTriangle,
  Car,
} from 'lucide-react';
import Layout from '../../components/Layout';
import StatusBadge from '../../components/StatusBadge';
import Modal from '../../components/Modal';
import EmptyState from '../../components/EmptyState';
import LoadingSpinner from '../../components/LoadingSpinner';
import { api } from '../../lib/api';
import { useLiveEvents } from '../../lib/ws';
import { useToast } from '../../lib/toast';
import { cn, formatDateTime, formatINR } from '../../lib/format';

const STATUS_TABS = [
  { id: 'all', label: 'All Trips' },
  { id: 'requested', label: 'Requested' },
  { id: 'accepted', label: 'Accepted' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'completed', label: 'Completed' },
  { id: 'cancelled', label: 'Cancelled' },
];

export default function MyTrips() {
  const toast = useToast();

  const [trips, setTrips] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');

  // Receipt modal
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [receiptLoading, setReceiptLoading] = useState(false);
  const [receiptData, setReceiptData] = useState(null);
  const [receiptTripId, setReceiptTripId] = useState(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  // Cancel modal
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelReason, setCancelReason] = useState('Plans changed');
  const [cancelling, setCancelling] = useState(false);

  // Feedback modal
  const [feedbackTarget, setFeedbackTarget] = useState(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [farePaid, setFarePaid] = useState('');
  const [overchargedFlag, setOverchargedFlag] = useState(false);
  const [submittingFb, setSubmittingFb] = useState(false);

  const loadTrips = useCallback(async () => {
    try {
      const data = await api.get('/api/trips');
      const list = Array.isArray(data) ? data : data?.trips || data?.items || [];
      setTrips(list);
    } catch (err) {
      toast.error(err.message || 'Failed to load trips.');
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

  const filteredTrips = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trips.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (!q) return true;
      return (
        String(t.trip_ref || '').toLowerCase().includes(q) ||
        String(t.pickup_name || '').toLowerCase().includes(q) ||
        String(t.drop_name || '').toLowerCase().includes(q) ||
        String(t.driver_name || '').toLowerCase().includes(q) ||
        String(t.vehicle_reg_number || '').toLowerCase().includes(q)
      );
    });
  }, [trips, statusFilter, search]);

  const openReceipt = async (trip) => {
    setReceiptTripId(trip.id);
    setReceiptOpen(true);
    setReceiptLoading(true);
    setReceiptData(null);
    try {
      const data = await api.get(`/api/trips/${trip.id}/receipt`);
      setReceiptData(data);
    } catch (err) {
      toast.error(err.message || 'Could not load digital receipt.');
      setReceiptOpen(false);
    } finally {
      setReceiptLoading(false);
    }
  };

  const handleDownloadPdf = async (tripId, tripRef) => {
    setDownloadingPdf(true);
    try {
      await api.download(
        `/api/trips/${tripId}/receipt.pdf`,
        `${tripRef || `trip-${tripId}`}-receipt.pdf`
      );
      toast.success('PDF receipt downloaded.');
    } catch (err) {
      toast.error(err.message || 'PDF download failed.');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleCancel = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await api.post(`/api/trips/${cancelTarget.id}/cancel`, {
        reason: cancelReason.trim() || 'Cancelled by passenger',
      });
      toast.success(`Trip ${cancelTarget.trip_ref} cancelled.`);
      setCancelTarget(null);
      loadTrips();
    } catch (err) {
      toast.error(err.message || 'Failed to cancel trip.');
    } finally {
      setCancelling(false);
    }
  };

  const openFeedback = (trip) => {
    setFeedbackTarget(trip);
    setRating(5);
    setComment('');
    setFarePaid(String(trip.final_fare || trip.estimated_fare || ''));
    setOverchargedFlag(false);
  };

  const handleSubmitFeedback = async () => {
    if (!feedbackTarget) return;
    setSubmittingFb(true);
    try {
      await api.post(`/api/trips/${feedbackTarget.id}/feedback`, {
        rating,
        comment: comment.trim(),
        fare_paid: farePaid !== '' ? Number(farePaid) : undefined,
        overcharged_flag: overchargedFlag,
      });
      toast.success(
        overchargedFlag
          ? 'Feedback submitted! You can also file an overcharging grievance.'
          : 'Thank you for rating your ride!'
      );
      setFeedbackTarget(null);
      loadTrips();
    } catch (err) {
      toast.error(err.message || 'Could not save feedback.');
    } finally {
      setSubmittingFb(false);
    }
  };

  return (
    <Layout title="My Trips & Receipts">
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-auto-600">
              Ride History &amp; Receipts
            </p>
            <h1 className="text-2xl font-extrabold text-slate-900">My Trips</h1>
            <p className="mt-1 text-sm text-slate-500">
              View digital receipts, download PDF invoices, verify driver QR codes, and rate
              completed rides.
            </p>
          </div>
          <Link to="/book" className="btn-amber shrink-0">
            <Navigation className="h-4 w-4" />
            Book New Ride
          </Link>
        </div>

        {/* Filters */}
        <div className="civic-card p-4 space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={cn(
                  'rounded-xl px-3 py-1.5 text-xs font-semibold transition',
                  statusFilter === tab.id
                    ? 'bg-navy-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by Trip Ref, route, driver, or vehicle number…"
              className="input-field pl-9"
            />
          </div>
        </div>

        {loading ? (
          <LoadingSpinner label="Loading trips…" />
        ) : filteredTrips.length === 0 ? (
          <EmptyState
            icon={History}
            title="No matching trips found"
            description="Adjust your status filter or book a standardized prepaid auto ride."
            action={
              <Link to="/book?preset=cbs-jnnce" className="btn-primary">
                Book CBS → JNNCE (5.2 km)
              </Link>
            }
          />
        ) : (
          <div className="space-y-3">
            {filteredTrips.map((trip) => {
              const qrToken =
                trip.driver_qr_token || trip.vehicle_qr_token || trip.driver?.qr_token;
              const canCancel = ['requested', 'accepted', 'arrived'].includes(trip.status);
              const canRate = trip.status === 'completed' && !trip.feedback && !trip.has_feedback;

              return (
                <div key={trip.id} className="civic-card p-5 transition hover:border-slate-300">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-extrabold text-navy-900 bg-navy-50 px-2 py-0.5 rounded-lg border border-navy-100">
                          {trip.trip_ref}
                        </span>
                        <StatusBadge status={trip.status} />
                        {trip.is_night ? (
                          <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                            Night Tariff
                          </span>
                        ) : null}
                        {(trip.over_limit_flag ||
                          Number(trip.distance_km || 0) > Number(trip.max_distance_km ?? 10)) && (
                          <span className="rounded-full bg-red-100 border border-red-300 px-2 py-0.5 text-[10px] font-extrabold text-red-800 inline-flex items-center gap-1">
                            <AlertTriangle className="h-3 w-3" />
                            &gt;{trip.max_distance_km ?? 10} km •{' '}
                            {formatINR(trip.over_distance_fine || 500)} Fine
                          </span>
                        )}
                      </div>

                      <h3 className="text-base font-extrabold text-slate-900">
                        {trip.pickup_name} → {trip.drop_name}
                      </h3>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                        <span>{formatDateTime(trip.requested_at)}</span>
                        <span>{trip.distance_km} km</span>
                        {(trip.driver_name || trip.vehicle_reg_number) && (
                          <span className="inline-flex items-center gap-1 text-slate-700 font-medium">
                            <Car className="h-3.5 w-3.5 text-navy-700" />
                            {trip.driver_name || 'Assigned Driver'}
                            {trip.vehicle_reg_number ? ` (${trip.vehicle_reg_number})` : ''}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end gap-2.5 shrink-0">
                      <div className="text-left sm:text-right">
                        <p className="text-[10px] font-semibold uppercase text-slate-500">
                          Approved Fare
                        </p>
                        <p className="text-2xl font-extrabold text-navy-900 tabular-nums">
                          {formatINR(trip.final_fare || trip.estimated_fare)}
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => openReceipt(trip)}
                          className="btn-secondary py-1.5 px-3 text-xs"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          Receipt
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadPdf(trip.id, trip.trip_ref)}
                          className="btn-primary py-1.5 px-3 text-xs"
                        >
                          <Download className="h-3.5 w-3.5" />
                          PDF
                        </button>
                        {qrToken && (
                          <Link
                            to={`/verify/${encodeURIComponent(qrToken)}`}
                            className="btn-emerald py-1.5 px-3 text-xs"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                            Verify QR
                          </Link>
                        )}
                        {canRate && (
                          <button
                            type="button"
                            onClick={() => openFeedback(trip)}
                            className="btn-amber py-1.5 px-3 text-xs"
                          >
                            <Star className="h-3.5 w-3.5" />
                            Rate
                          </button>
                        )}
                        {canCancel && (
                          <button
                            type="button"
                            onClick={() => {
                              setCancelReason('Plans changed');
                              setCancelTarget(trip);
                            }}
                            className="btn-secondary py-1.5 px-3 text-xs text-red-700 border-red-200 hover:bg-red-50"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Cancel
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Digital Receipt Modal */}
      <Modal
        open={receiptOpen}
        onClose={() => setReceiptOpen(false)}
        title="Digital Prepaid Trip Receipt"
        subtitle="Shivamogga Traffic Police • Standardized Tariff Invoice"
        size="md"
        footer={
          <>
            <button type="button" onClick={() => setReceiptOpen(false)} className="btn-secondary">
              Close
            </button>
            {receiptTripId && (
              <button
                type="button"
                onClick={() => handleDownloadPdf(receiptTripId, receiptData?.trip_ref)}
                disabled={downloadingPdf}
                className="btn-primary"
              >
                <Download className="h-4 w-4" />
                {downloadingPdf ? 'Downloading…' : 'Download PDF Receipt'}
              </button>
            )}
          </>
        }
      >
        {receiptLoading ? (
          <LoadingSpinner label="Fetching receipt…" />
        ) : receiptData ? (
          <div className="space-y-4 text-xs">
            <div className="rounded-xl bg-navy-900 px-4 py-3 text-white flex items-center justify-between">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-auto-300">Trip Reference</p>
                <p className="font-mono text-base font-extrabold">{receiptData.trip_ref}</p>
              </div>
              <StatusBadge status={receiptData.status} className="bg-white/95" />
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 border border-slate-200 p-3.5">
              <div>
                <p className="text-[10px] font-semibold uppercase text-slate-500">Pickup</p>
                <p className="font-bold text-slate-900">{receiptData.pickup_name}</p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase text-slate-500">Drop</p>
                <p className="font-bold text-slate-900">{receiptData.drop_name}</p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase text-slate-500">Passenger</p>
                <p className="font-semibold text-slate-800">{receiptData.passenger_name || '—'}</p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase text-slate-500">Driver / Auto</p>
                <p className="font-semibold text-slate-800">
                  {receiptData.driver_name || '—'}
                  {receiptData.vehicle_reg_number ? ` • ${receiptData.vehicle_reg_number}` : ''}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase text-slate-500">Distance</p>
                <p className="font-semibold text-slate-800">{receiptData.distance_km} km</p>
              </div>
              <div>
                <p className="text-[10px] font-semibold uppercase text-slate-500">Fare Rule</p>
                <p className="font-semibold text-slate-800">
                  v{receiptData.fare_rule_version} ({formatDateTime(receiptData.requested_at)})
                </p>
              </div>
            </div>

            <div className="space-y-1.5 px-1">
              {(receiptData.fare_breakdown
                ? Object.entries(receiptData.fare_breakdown)
                : [
                    ['Base Fare', receiptData.base_fare],
                    ['Distance Charge', receiptData.distance_charge],
                    ['Waiting Charge', receiptData.waiting_charge],
                    ['Luggage Charge', receiptData.luggage_charge],
                    ['Prepaid Fee', receiptData.prepaid_fee],
                    ['Night Surcharge', receiptData.night_surcharge],
                  ]
              )
                .filter(([, val]) => val !== undefined && val !== null)
                .map(([label, val]) => (
                  <div key={label} className="flex justify-between py-1 border-b border-slate-100">
                    <span className="text-slate-600 capitalize">{label.replace(/_/g, ' ')}</span>
                    <span className="font-semibold text-slate-900">{formatINR(val)}</span>
                  </div>
                ))}

              <div className="flex justify-between pt-2 text-base font-extrabold text-navy-900">
                <span>Total Official Fare</span>
                <span>{formatINR(receiptData.final_fare ?? receiptData.total_fare)}</span>
              </div>
            </div>

            {(receiptData.over_limit_flag ||
              Number(receiptData.excess_distance_km || 0) > 0 ||
              Number(receiptData.distance_km || 0) > Number(receiptData.max_distance_km ?? 10)) && (
              <div className="rounded-xl border-2 border-red-300 bg-red-50 px-3.5 py-2.5 text-red-900 space-y-0.5">
                <p className="font-extrabold flex items-center gap-1.5 text-xs">
                  <AlertTriangle className="h-4 w-4 text-red-600 shrink-0" />
                  OVER-DISTANCE PERMIT WARNING (&gt;{receiptData.max_distance_km ?? 10} km Limit)
                </p>
                <p className="text-[11px] text-red-800">
                  Trip exceeded the {receiptData.max_distance_km ?? 10} km auto limit by{' '}
                  <strong>
                    {(
                      Number(receiptData.excess_distance_km) ||
                      Math.max(
                        0,
                        Number(receiptData.distance_km || 0) -
                          Number(receiptData.max_distance_km ?? 10)
                      )
                    ).toFixed(2)}{' '}
                    km
                  </strong>
                  . Applicable Traffic Police fine:{' '}
                  <strong>{formatINR(receiptData.over_distance_fine || 500)}</strong>.
                </p>
              </div>
            )}

            <div className="flex justify-between items-center rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-[11px] text-amber-900">
              <span>Charged more than this receipt?</span>
              <Link
                to={`/grievances?tripId=${receiptTripId}&category=overcharging&expected=${encodeURIComponent(
                  receiptData.final_fare ?? receiptData.total_fare ?? ''
                )}`}
                onClick={() => setReceiptOpen(false)}
                className="font-bold underline hover:text-red-700"
              >
                Report Overcharging →
              </Link>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Cancel Modal */}
      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title="Cancel Trip"
        subtitle={cancelTarget?.trip_ref}
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setCancelTarget(null)} className="btn-secondary">
              Keep Trip
            </button>
            <button
              type="button"
              onClick={handleCancel}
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
            Cancel ride from <strong>{cancelTarget?.pickup_name}</strong> to{' '}
            <strong>{cancelTarget?.drop_name}</strong>?
          </p>
          <div>
            <label className="label-text">Reason</label>
            <input
              type="text"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              className="input-field"
            />
          </div>
        </div>
      </Modal>

      {/* Rate & Feedback Modal */}
      <Modal
        open={Boolean(feedbackTarget)}
        onClose={() => setFeedbackTarget(null)}
        title="Rate & Feedback"
        subtitle={feedbackTarget ? `${feedbackTarget.trip_ref} • ${feedbackTarget.driver_name || 'Auto Driver'}` : ''}
        size="md"
        footer={
          <>
            <button type="button" onClick={() => setFeedbackTarget(null)} className="btn-secondary">
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSubmitFeedback}
              disabled={submittingFb}
              className="btn-amber"
            >
              {submittingFb ? 'Submitting…' : 'Submit Feedback'}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className="label-text">Your Rating</label>
            <div className="flex items-center gap-2">
              {[1, 2, 3, 4, 5].map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => setRating(num)}
                  className={cn(
                    'flex h-11 w-11 items-center justify-center rounded-xl border transition',
                    num <= rating
                      ? 'border-auto-500 bg-amber-50 text-auto-500'
                      : 'border-slate-200 bg-white text-slate-300 hover:border-slate-300'
                  )}
                  aria-label={`Rate ${num} stars`}
                >
                  <Star className={cn('h-6 w-6', num <= rating && 'fill-auto-500')} />
                </button>
              ))}
              <span className="ml-2 text-sm font-bold text-slate-700">{rating} / 5</span>
            </div>
          </div>

          <div>
            <label className="label-text">Actual Fare Paid (₹)</label>
            <input
              type="number"
              min="0"
              step="1"
              value={farePaid}
              onChange={(e) => {
                setFarePaid(e.target.value);
                const expected = Number(
                  feedbackTarget?.final_fare || feedbackTarget?.estimated_fare || 0
                );
                if (expected > 0 && Number(e.target.value) > expected + 5) {
                  setOverchargedFlag(true);
                }
              }}
              className="input-field"
              placeholder="Amount actually paid to driver"
            />
            {feedbackTarget && (
              <p className="mt-1 text-[11px] text-slate-500">
                Official receipt fare:{' '}
                <strong>{formatINR(feedbackTarget.final_fare || feedbackTarget.estimated_fare)}</strong>
              </p>
            )}
          </div>

          <label className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/70 p-3 cursor-pointer">
            <input
              type="checkbox"
              checked={overchargedFlag}
              onChange={(e) => setOverchargedFlag(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-red-300 text-red-600"
            />
            <div className="text-xs">
              <p className="font-bold text-red-800 flex items-center gap-1">
                <AlertTriangle className="h-3.5 w-3.5" />
                Driver charged more than the standardized fare
              </p>
              <p className="text-red-700 mt-0.5">
                Flags this ride for Shivamogga Traffic Police review.
              </p>
            </div>
          </label>

          <div>
            <label className="label-text">Comments (Optional)</label>
            <textarea
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              className="input-field"
              placeholder="Share your experience with punctuality, cleanliness, safety…"
            />
          </div>
        </div>
      </Modal>
    </Layout>
  );
}
