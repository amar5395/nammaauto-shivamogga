import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Navigation,
  Sparkles,
  MapPin,
  Briefcase,
  Moon,
  CheckCircle2,
  QrCode,
  Car,
  ArrowLeftRight,
  ShieldCheck,
  Info,
  FileText,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import Layout from '../../components/Layout';
import StandMap from '../../components/StandMap';
import LocationAutocomplete from '../../components/LocationAutocomplete';
import StatusBadge from '../../components/StatusBadge';
import LoadingSpinner from '../../components/LoadingSpinner';
import { api } from '../../lib/api';
import { useLiveEvents } from '../../lib/ws';
import { useToast } from '../../lib/toast';
import {
  CITY_BUS_STAND,
  cn,
  formatDateTime,
  formatINR,
} from '../../lib/format';

export default function AutoBooking() {
  const [searchParams] = useSearchParams();
  const toast = useToast();

  const [stands, setStands] = useState([]);
  const [landmarks, setLandmarks] = useState([]);
  const [fareRule, setFareRule] = useState(null);
  const [loadingInit, setLoadingInit] = useState(true);

  // Form state
  const [pickupOpt, setPickupOpt] = useState(null);
  const [dropOpt, setDropOpt] = useState(null);
  const [luggageCount, setLuggageCount] = useState(0);
  const [pickupApproachM, setPickupApproachM] = useState(() => {
    const raw = Number(searchParams.get('approach') || 0);
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
  });
  const [isNight, setIsNight] = useState(false);
  const [notes, setNotes] = useState('');

  // Fare preview state
  const [fareEstimate, setFareEstimate] = useState(null);
  const [estimating, setEstimating] = useState(false);

  // Booking confirmation state
  const [submitting, setSubmitting] = useState(false);
  const [confirmedTrip, setConfirmedTrip] = useState(null);

  const locationOptions = useMemo(() => {
    const seen = new Set();
    const out = [];
    landmarks.forEach((lm, idx) => {
      const key = `lm-${lm.id ?? idx}`;
      if (!seen.has(String(lm.name).toLowerCase())) {
        seen.add(String(lm.name).toLowerCase());
        out.push({
          key,
          name: lm.name,
          area: lm.area || '',
          lat: Number(lm.lat),
          lng: Number(lm.lng),
          type: lm.type || lm.category || 'landmark',
          standId: lm.stand_id || null,
        });
      }
    });
    stands.forEach((s) => {
      const normName = String(s.name).toLowerCase();
      const existing = out.find((o) => o.name.toLowerCase() === normName);
      if (existing) {
        existing.standId = s.id;
        existing.type = 'stand';
      } else {
        out.push({
          key: `st-${s.id}`,
          name: s.name,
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

  const findOptionByKeyword = useCallback(
    (keyword) => {
      const q = keyword.toLowerCase();
      return locationOptions.find((o) => o.name.toLowerCase().includes(q)) || null;
    },
    [locationOptions]
  );

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const [standsRes, landmarksRes, fareRuleRes] = await Promise.allSettled([
          api.get('/api/stands'),
          api.get('/api/stands/landmarks'),
          api.get('/api/fares/current'),
        ]);
        if (!active) return;
        const sList =
          standsRes.status === 'fulfilled'
            ? Array.isArray(standsRes.value)
              ? standsRes.value
              : standsRes.value?.stands || standsRes.value?.items || []
            : [];
        const lList =
          landmarksRes.status === 'fulfilled'
            ? Array.isArray(landmarksRes.value)
              ? landmarksRes.value
              : landmarksRes.value?.landmarks || landmarksRes.value?.items || []
            : [];
        setStands(sList);
        setLandmarks(lList);
        if (fareRuleRes.status === 'fulfilled' && fareRuleRes.value) {
          setFareRule(fareRuleRes.value);
        }
      } finally {
        if (active) setLoadingInit(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, []);

  // Apply URL query presets once options are ready
  useEffect(() => {
    if (!locationOptions.length || pickupOpt || dropOpt) return;
    const preset = searchParams.get('preset');
    const standId = searchParams.get('standId');

    if (preset === 'cbs-jnnce') {
      const cbs = findOptionByKeyword('city bus stand');
      const jnnce = findOptionByKeyword('jnnce');
      if (cbs) setPickupOpt(cbs);
      if (jnnce) setDropOpt(jnnce);
      return;
    }

    if (preset === 'cbs-ku') {
      const cbs = findOptionByKeyword('city bus stand');
      const ku = findOptionByKeyword('kuvempu');
      if (cbs) setPickupOpt(cbs);
      if (ku) setDropOpt(ku);
      return;
    }

    if (standId) {
      const matchStand = locationOptions.find((o) => String(o.standId) === String(standId));
      if (matchStand) setPickupOpt(matchStand);
    }

    const qPickup = searchParams.get('pickup');
    const qDrop = searchParams.get('drop');
    const qPlat = Number(searchParams.get('plat'));
    const qPlng = Number(searchParams.get('plng'));
    const qDlat = Number(searchParams.get('dlat'));
    const qDlng = Number(searchParams.get('dlng'));
    if (qPickup) {
      const matchP = findOptionByKeyword(qPickup);
      if (matchP) {
        setPickupOpt(matchP);
      } else if (Number.isFinite(qPlat) && Number.isFinite(qPlng) && qPlat && qPlng) {
        setPickupOpt({
          key: `url-p-${qPlat}-${qPlng}`,
          name: qPickup,
          area: 'Shivamogga',
          lat: qPlat,
          lng: qPlng,
          type: 'map_place',
          standId: null,
        });
      }
    }
    if (qDrop) {
      const matchD = findOptionByKeyword(qDrop);
      if (matchD) {
        setDropOpt(matchD);
      } else if (Number.isFinite(qDlat) && Number.isFinite(qDlng) && qDlat && qDlng) {
        setDropOpt({
          key: `url-d-${qDlat}-${qDlng}`,
          name: qDrop,
          area: 'Shivamogga',
          lat: qDlat,
          lng: qDlng,
          type: 'map_place',
          standId: null,
        });
      }
    }
  }, [locationOptions, pickupOpt, dropOpt, searchParams, findOptionByKeyword]);

  const maxDistanceKm = Number(fareRule?.max_distance_km ?? 10);
  const fineAmount = Number(fareRule?.over_distance_fine_amount ?? 500);

  const applyCbsJnncePreset = () => {
    const cbs = findOptionByKeyword('city bus stand');
    const jnnce = findOptionByKeyword('jnnce');
    if (cbs) setPickupOpt(cbs);
    if (jnnce) setDropOpt(jnnce);
    toast.success(`Preset applied: City Bus Stand → JNNCE College (5.2 km • Within ${maxDistanceKm} km)`);
  };

  const applyCbsRailwayPreset = () => {
    const cbs = findOptionByKeyword('city bus stand');
    const rly = findOptionByKeyword('railway station');
    if (cbs) setPickupOpt(cbs);
    if (rly) setDropOpt(rly);
    toast.success(`Legal ≤${maxDistanceKm} km preset applied: City Bus Stand → Railway Station (1.2 km)`);
  };

  const swapPoints = () => {
    const prevP = pickupOpt;
    setPickupOpt(dropOpt);
    setDropOpt(prevP);
  };

  // Auto-calculate standardized fare whenever inputs change
  useEffect(() => {
    if (!pickupOpt || !dropOpt || pickupOpt.key === dropOpt.key) {
      setFareEstimate(null);
      return undefined;
    }
    let active = true;
    const timer = setTimeout(async () => {
      setEstimating(true);
      try {
        const res = await api.post('/api/fares/calculate', {
          pickup_lat: pickupOpt.lat,
          pickup_lng: pickupOpt.lng,
          drop_lat: dropOpt.lat,
          drop_lng: dropOpt.lng,
          pickup_name: pickupOpt.name,
          drop_name: dropOpt.name,
          wait_minutes: 0,
          luggage_count: Number(luggageCount) || 0,
          pickup_approach_m: Math.max(0, Number(pickupApproachM) || 0),
          is_night: isNight,
        });
        if (active) setFareEstimate(res);
      } catch {
        if (active) setFareEstimate(null);
      } finally {
        if (active) setEstimating(false);
      }
    }, 200);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [pickupOpt, dropOpt, luggageCount, pickupApproachM, isNight]);

  // Listen to live WebSocket updates for the confirmed trip
  const refreshTrip = useCallback(async (tripId) => {
    try {
      const data = await api.get(`/api/trips/${tripId}`);
      if (data) setConfirmedTrip(data);
    } catch {
      // silent
    }
  }, []);

  useLiveEvents(
    useCallback(
      (evt) => {
        if (!confirmedTrip) return;
        const evtTripId = evt?.payload?.trip_id ?? evt?.payload?.id;
        if (
          (evt?.type === 'trip_updated' || evt?.type === 'booking_created') &&
          (!evtTripId || Number(evtTripId) === Number(confirmedTrip.id))
        ) {
          refreshTrip(confirmedTrip.id);
          if (evt?.payload?.status) {
            toast.info(`Trip update: ${evt.payload.status.replace(/_/g, ' ')}`);
          }
        }
      },
      [confirmedTrip, refreshTrip, toast]
    ),
    Boolean(confirmedTrip)
  );

  const handleConfirmBooking = async (e) => {
    e.preventDefault();
    if (!pickupOpt || !dropOpt) {
      toast.warning('Please select both pickup and drop locations.');
      return;
    }
    if (pickupOpt.key === dropOpt.key) {
      toast.warning('Pickup and drop locations must be different.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.post('/api/bookings', {
        pickup_name: pickupOpt.name,
        pickup_lat: pickupOpt.lat,
        pickup_lng: pickupOpt.lng,
        drop_name: dropOpt.name,
        drop_lat: dropOpt.lat,
        drop_lng: dropOpt.lng,
        stand_id: pickupOpt.standId || undefined,
        wait_minutes: 0,
        luggage_count: Number(luggageCount) || 0,
        pickup_approach_m: Math.max(0, Number(pickupApproachM) || 0),
        is_night: Boolean(isNight),
        notes: notes.trim() || undefined,
      });
      const trip = res?.trip || res;
      setConfirmedTrip(trip);
      toast.success(`Prepaid auto booked! Ref: ${trip.trip_ref}`);
    } catch (err) {
      toast.error(err.message || 'Could not complete booking.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loadingInit) {
    return (
      <Layout title="Book Prepaid Auto">
        <LoadingSpinner fullPage label="Loading Shivamogga stands & landmarks…" />
      </Layout>
    );
  }

  // Confirmed Booking View
  if (confirmedTrip) {
    const driverName = confirmedTrip.driver_name || confirmedTrip.driver?.full_name;
    const vehicleReg = confirmedTrip.vehicle_reg_number || confirmedTrip.vehicle?.vehicle_reg_number;
    const qrToken =
      confirmedTrip.driver_qr_token ||
      confirmedTrip.vehicle_qr_token ||
      confirmedTrip.driver?.qr_token ||
      confirmedTrip.vehicle?.qr_token;
    const driverCode = confirmedTrip.driver_code || confirmedTrip.driver?.driver_code;
    const confirmedMaxKm = Number(confirmedTrip.max_distance_km ?? maxDistanceKm);
    const confirmedFine = Number(confirmedTrip.over_distance_fine ?? fineAmount);
    const confirmedOverLimit =
      Boolean(confirmedTrip.over_limit_flag) || Number(confirmedTrip.distance_km || 0) > confirmedMaxKm;
    const confirmedExcess =
      Number(confirmedTrip.excess_distance_km) > 0
        ? Number(confirmedTrip.excess_distance_km)
        : Math.max(0, Number(confirmedTrip.distance_km || 0) - confirmedMaxKm);

    return (
      <Layout title="Booking Confirmed">
        <div className="mx-auto max-w-4xl space-y-6">
          {/* Over-Distance Warning Banner on Confirmed Booking */}
          {confirmedOverLimit && (
            <div className="rounded-2xl border-2 border-red-300 bg-red-50 px-5 py-4 flex items-start gap-3 text-red-900 shadow-sm">
              <AlertCircle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
              <div className="text-xs sm:text-sm space-y-0.5">
                <p className="font-extrabold">
                  Over-Distance Permit Warning: Exceeds {confirmedMaxKm} km Auto Limit
                </p>
                <p className="text-red-800">
                  This trip is <strong>{Number(confirmedTrip.distance_km).toFixed(2)} km</strong>{' '}
                  ({confirmedExcess.toFixed(2)} km over limit). A Traffic Police fine of{' '}
                  <strong>{formatINR(confirmedFine)}</strong> is applicable upon trip completion.
                </p>
              </div>
            </div>
          )}

          {/* Success Header */}
          <div className="civic-card-3d overflow-hidden border-2 border-emerald-500">
            <div className="bg-emerald-600 px-6 py-5 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/20">
                  <CheckCircle2 className="h-7 w-7" />
                </div>
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-100">
                    Prepaid Booking Confirmed • Live Updates Active
                  </p>
                  <h1 className="text-2xl font-extrabold">{confirmedTrip.trip_ref}</h1>
                </div>
              </div>
              <StatusBadge status={confirmedTrip.status} className="bg-white/95" />
            </div>

            <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Assigned Driver / Vehicle Card */}
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Assigned Auto &amp; Driver
                </p>
                {driverName ? (
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-navy-900 text-auto-400">
                      <Car className="h-7 w-7" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-base font-extrabold text-slate-900 truncate">{driverName}</p>
                      {driverCode && (
                        <p className="font-mono text-xs text-slate-500">{driverCode}</p>
                      )}
                      {vehicleReg && (
                        <span className="mt-1 inline-block rounded-lg border-2 border-slate-900 bg-auto-300 px-2.5 py-0.5 font-mono text-xs font-black tracking-wider text-slate-900">
                          {vehicleReg}
                        </span>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2.5 text-sm text-slate-600 py-2">
                    <Loader2 className="h-5 w-5 animate-spin text-auto-600 shrink-0" />
                    <span>
                      Finding the nearest verified online auto driver. This screen updates
                      automatically via WebSocket.
                    </span>
                  </div>
                )}

                <div className="pt-2 border-t border-slate-200 flex flex-wrap gap-2">
                  <Link
                    to={qrToken ? `/verify/${encodeURIComponent(qrToken)}` : '/verify'}
                    className="btn-emerald flex-1"
                  >
                    <QrCode className="h-4 w-4" />
                    Verify Driver QR
                  </Link>
                  <Link to="/trips" className="btn-secondary flex-1">
                    <FileText className="h-4 w-4" />
                    Trip &amp; Receipt
                  </Link>
                </div>
              </div>

              {/* Fare & Route Summary */}
              <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-2.5 text-sm">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Prepaid Tariff Summary
                </p>
                <div className="space-y-1.5 text-xs">
                  <p>
                    <span className="font-semibold text-emerald-700">Pickup:</span>{' '}
                    <span className="font-bold text-slate-900">{confirmedTrip.pickup_name}</span>
                  </p>
                  <p>
                    <span className="font-semibold text-red-700">Drop:</span>{' '}
                    <span className="font-bold text-slate-900">{confirmedTrip.drop_name}</span>
                  </p>
                  <p className="text-slate-500">
                    Booked: {formatDateTime(confirmedTrip.requested_at)} • Est. Distance:{' '}
                    {confirmedTrip.distance_km} km
                  </p>
                </div>
                <div className="border-t border-slate-100 pt-2.5 space-y-1 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Base + Distance Charge</span>
                    <span className="font-semibold">
                      {formatINR(
                        Number(confirmedTrip.base_fare || 0) +
                          Number(confirmedTrip.distance_charge || 0)
                      )}
                    </span>
                  </div>
                  {Number(confirmedTrip.waiting_charge || 0) > 0 && (
                    <div className="flex justify-between">
                      <span className="text-slate-600">Waiting Charge</span>
                      <span className="font-semibold">{formatINR(confirmedTrip.waiting_charge)}</span>
                    </div>
                  )}
                  {Number(confirmedTrip.luggage_charge || 0) > 0 && (
                    <div className="flex justify-between">
                      <span className="text-slate-600">Luggage Charge</span>
                      <span className="font-semibold">{formatINR(confirmedTrip.luggage_charge)}</span>
                    </div>
                  )}
                  {Number(confirmedTrip.prepaid_fee || 0) > 0 && (
                    <div className="flex justify-between">
                      <span className="text-slate-600">Prepaid Booth Fee</span>
                      <span className="font-semibold">{formatINR(confirmedTrip.prepaid_fee)}</span>
                    </div>
                  )}
                  {Number(confirmedTrip.night_surcharge || 0) > 0 && (
                    <div className="flex justify-between text-amber-800">
                      <span>Night Surcharge</span>
                      <span className="font-semibold">{formatINR(confirmedTrip.night_surcharge)}</span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-extrabold text-navy-900">
                    <span>Approved Total Fare</span>
                    <span>{formatINR(confirmedTrip.final_fare || confirmedTrip.estimated_fare)}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <StandMap
            stands={stands}
            pickup={{
              name: confirmedTrip.pickup_name,
              lat: confirmedTrip.pickup_lat,
              lng: confirmedTrip.pickup_lng,
            }}
            drop={{
              name: confirmedTrip.drop_name,
              lat: confirmedTrip.drop_lat,
              lng: confirmedTrip.drop_lng,
            }}
            height="320px"
            hideUnrelatedStands={true}
          />

          <div className="flex flex-wrap gap-3 justify-between">
            <button
              type="button"
              onClick={() => setConfirmedTrip(null)}
              className="btn-secondary"
            >
              Book Another Auto
            </button>
            <Link to="/passenger" className="btn-primary">
              Back to Dashboard
            </Link>
          </div>
        </div>
      </Layout>
    );
  }

  const estMaxKm = Number(fareEstimate?.max_distance_km ?? maxDistanceKm);
  const estFineAmt = Number(fareEstimate?.over_distance_fine ?? fineAmount);
  const estExceedsLimit = Boolean(
    fareEstimate &&
      (fareEstimate.exceeds_max_distance || Number(fareEstimate.distance_km || 0) > estMaxKm)
  );
  const estExcessKm = fareEstimate
    ? Number(fareEstimate.excess_distance_km) > 0
      ? Number(fareEstimate.excess_distance_km)
      : Math.max(0, Number(fareEstimate.distance_km || 0) - estMaxKm)
    : 0;

  return (
    <Layout title="Book Prepaid Auto">
      <div className="space-y-6">
        {/* Header + 1-click presets */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-auto-600">
              Standardized Tariff Booking
            </p>
            <h1 className="text-2xl font-extrabold text-slate-900">
              Book a Prepaid Auto-Rickshaw
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Lock in the Shivamogga Traffic Police approved fare before you board. Smart matching
              assigns the highest-rated available verified driver.
            </p>
          </div>

          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              onClick={applyCbsJnncePreset}
              className="btn-amber text-xs sm:text-sm"
            >
              <Sparkles className="h-4 w-4" />
              {CITY_BUS_STAND.name} → JNNCE College (5.2 km • Within {maxDistanceKm} km)
            </button>
            <button
              type="button"
              onClick={applyCbsRailwayPreset}
              className="btn-emerald text-xs sm:text-sm"
            >
              <CheckCircle2 className="h-4 w-4" />
              {CITY_BUS_STAND.name} → Railway Station (1.2 km)
            </button>
          </div>
        </div>

        {/* 10 km Max Limit & ₹500 Fine Info Bar */}
        <div className="civic-card-3d border border-amber-300 bg-amber-50/90 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
          <div className="flex items-center gap-2 font-semibold">
            <AlertCircle className="h-4 w-4 text-amber-700 shrink-0" />
            <span>
              <strong>Shivamogga Auto Permit Rule:</strong> Maximum single-trip distance is{' '}
              <strong>{maxDistanceKm} km</strong>. Exceeding this limit triggers an automatic{' '}
              <strong className="text-red-700">{formatINR(fineAmount)} Traffic Police fine</strong>.
            </span>
          </div>
          <span className="rounded-full bg-white border border-amber-300 px-2.5 py-0.5 font-bold text-amber-900">
            Max {maxDistanceKm} km • Fine {formatINR(fineAmount)}
          </span>
        </div>

        {/* Stepper Guide */}
        <div className="grid grid-cols-3 gap-3 text-xs">
          {[
            { step: 1, title: 'Select Route', done: Boolean(pickupOpt && dropOpt) },
            { step: 2, title: 'Review Official Fare', done: Boolean(fareEstimate) },
            { step: 3, title: 'Confirm & Verify QR', done: Boolean(confirmedTrip) },
          ].map((item) => (
            <div
              key={item.step}
              className={cn(
                'flex items-center gap-2.5 rounded-xl border px-3 py-2.5 font-semibold',
                item.done
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-slate-200 bg-white text-slate-600'
              )}
            >
              <span
                className={cn(
                  'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold',
                  item.done ? 'bg-emerald-600 text-white' : 'bg-navy-900 text-white'
                )}
              >
                {item.done ? '✓' : item.step}
              </span>
              <span className="truncate">{item.title}</span>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Booking Form */}
          <form onSubmit={handleConfirmBooking} className="lg:col-span-5 space-y-4">
            <div className="civic-card-3d p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-extrabold text-slate-900">1. Pickup &amp; Drop</h2>
                <button
                  type="button"
                  onClick={swapPoints}
                  disabled={!pickupOpt && !dropOpt}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                >
                  <ArrowLeftRight className="h-3.5 w-3.5" />
                  Swap
                </button>
              </div>

              <LocationAutocomplete
                id="booking-pickup"
                label="Pickup Point"
                placeholder="Type source stand, area, or college in Shivamogga…"
                options={locationOptions}
                value={pickupOpt}
                onChange={setPickupOpt}
                pinColor="text-emerald-600"
                allowCurrentLocation
                allowMapPick
                mapMode="pickup"
                required
              />

              <LocationAutocomplete
                id="booking-drop"
                label="Drop Destination"
                placeholder="Type destination area, street, or landmark…"
                options={locationOptions}
                value={dropOpt}
                onChange={setDropOpt}
                pinColor="text-red-600"
                allowMapPick
                mapMode="drop"
                required
              />

              {pickupOpt && dropOpt && pickupOpt.key === dropOpt.key && (
                <div className="flex items-center gap-2 rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  Pickup and drop points must be different.
                </div>
              )}

              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="label-text mb-0 flex items-center gap-1">
                    <MapPin className="h-3 w-3 text-sky-600" />
                    Distance from Exact Pickup (Approach Fee)
                  </label>
                  <span className="rounded-full bg-sky-50 border border-sky-200 px-2 py-0.5 text-[10px] font-bold text-sky-800">
                    {pickupApproachM < Number(fareRule?.pickup_free_distance_m ?? 500)
                      ? 'Free Zone'
                      : `${pickupApproachM} m`}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { m: 0, label: 'At pickup (₹0)' },
                    { m: 250, label: '250 m (₹0)' },
                    { m: 500, label: '500 m (+₹5)' },
                    { m: 750, label: '750 m (+₹10)' },
                    { m: 1000, label: '1 km (+₹15)' },
                    { m: 1500, label: '1.5 km (+₹25)' },
                  ].map((opt) => (
                    <button
                      key={opt.m}
                      type="button"
                      onClick={() => setPickupApproachM(opt.m)}
                      className={cn(
                        'rounded-full border px-2.5 py-1 text-[10px] font-bold transition',
                        Number(pickupApproachM) === opt.m
                          ? 'border-navy-900 bg-navy-900 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-sky-50 hover:border-sky-300'
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    max="10000"
                    step="50"
                    value={pickupApproachM}
                    onChange={(e) => setPickupApproachM(Math.max(0, Number(e.target.value) || 0))}
                    className="input-field py-1.5 text-xs"
                    placeholder="Meters away from pickup (e.g. 250)"
                  />
                  <span className="text-[11px] font-semibold text-slate-500 shrink-0">meters</span>
                </div>
                <p className="text-[10px] text-slate-500">
                  Free under {fareRule?.pickup_free_distance_m ?? 500} m (including 250 m); starting at {fareRule?.pickup_free_distance_m ?? 500} m,{' '}
                  <strong>₹{fareRule?.pickup_fee_per_step ?? 5} per {fareRule?.pickup_fee_step_m ?? 250} m</strong>{' '}
                  (max ₹{fareRule?.pickup_fee_max ?? 75}) so the driver can reach your exact spot.
                </p>
              </div>

              <div className="pt-2 border-t border-slate-100">
                <label className="label-text flex items-center gap-1">
                  <Briefcase className="h-3 w-3" />
                  Luggage Bags
                </label>
                <input
                  type="number"
                  min="0"
                  max="10"
                  value={luggageCount}
                  onChange={(e) => setLuggageCount(e.target.value)}
                  className="input-field"
                />
              </div>

              <label className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 cursor-pointer hover:bg-slate-100 transition">
                <div className="flex items-center gap-2.5">
                  <Moon className="h-4 w-4 text-navy-900" />
                  <div>
                    <p className="text-xs font-bold text-slate-900">Night Journey Tariff</p>
                    <p className="text-[11px] text-slate-500">Applies approved night surcharge</p>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={isNight}
                  onChange={(e) => setIsNight(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-navy-900 focus:ring-auto-500"
                />
              </label>

              <div>
                <label className="label-text">Note for Driver (Optional)</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="input-field"
                  placeholder="e.g., Waiting near Platform 2 gate"
                />
              </div>
            </div>

            {/* Transparent Fare Breakdown */}
            <div className="civic-card-3d p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-extrabold text-slate-900">
                  2. Official Fare Breakdown
                </h2>
                {fareEstimate?.fare_rule_version && (
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                    Rule v{fareEstimate.fare_rule_version}
                  </span>
                )}
              </div>

              {estimating ? (
                <div className="flex items-center gap-2 py-4 text-xs text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin text-navy-900" />
                  Calculating Traffic Police standardized fare…
                </div>
              ) : fareEstimate ? (
                <div className="space-y-2 text-xs">
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-navy-50 border border-navy-100 p-3">
                    <div>
                      <p className="text-[10px] font-semibold uppercase text-slate-500">
                        Est. Road Distance
                      </p>
                      <p className="text-sm font-extrabold text-navy-900">
                        {fareEstimate.distance_km} km
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] font-semibold uppercase text-slate-500">
                        Est. Duration
                      </p>
                      <p className="text-sm font-extrabold text-navy-900">
                        ~{fareEstimate.est_duration_min} min
                      </p>
                    </div>
                  </div>

                  {estExceedsLimit && (
                    <div className="rounded-xl border-2 border-red-300 bg-red-50 p-3 text-red-900 space-y-1">
                      <p className="flex items-center gap-1.5 font-extrabold text-xs">
                        <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
                        OVER-DISTANCE WARNING (&gt;{estMaxKm} km Limit)
                      </p>
                      <p className="text-[11px] leading-relaxed text-red-800">
                        This route exceeds the <strong>{estMaxKm} km</strong> auto-rickshaw limit
                        by <strong>{estExcessKm.toFixed(2)} km</strong>. A{' '}
                        <strong>{formatINR(estFineAmt || fineAmount)} Traffic Police fine</strong>{' '}
                        applies if an auto crosses {estMaxKm} km. Consider booking a legal ≤
                        {estMaxKm} km route instead.
                      </p>
                    </div>
                  )}

                  <div className="space-y-1.5 pt-1">
                    <div className="flex justify-between">
                      <span className="text-slate-600">Minimum Base Fare</span>
                      <span className="font-semibold text-slate-900">
                        {formatINR(fareEstimate.base_fare)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">
                        Extra Distance ({fareEstimate.extra_distance_km} km)
                      </span>
                      <span className="font-semibold text-slate-900">
                        {formatINR(fareEstimate.distance_charge)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Luggage Charge ({luggageCount} bags)</span>
                      <span className="font-semibold text-slate-900">
                        {formatINR(fareEstimate.luggage_charge)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Prepaid Booth Fee</span>
                      <span className="font-semibold text-slate-900">
                        {formatINR(fareEstimate.prepaid_fee)}
                      </span>
                    </div>
                    {Number(fareEstimate.pickup_convenience_fee || 0) > 0 && (
                      <div className="flex justify-between text-sky-800 font-semibold">
                        <span>
                          Pickup Convenience Fee ({Math.round(fareEstimate.pickup_approach_m || pickupApproachM)} m)
                        </span>
                        <span>+{formatINR(fareEstimate.pickup_convenience_fee)}</span>
                      </div>
                    )}
                    {Number(fareEstimate.night_surcharge || 0) > 0 && (
                      <div className="flex justify-between text-amber-800 font-semibold">
                        <span>Night Surcharge</span>
                        <span>+{formatINR(fareEstimate.night_surcharge)}</span>
                      </div>
                    )}
                    <div className="flex items-center justify-between border-t-2 border-slate-200 pt-2.5 mt-2">
                      <span className="text-sm font-extrabold text-navy-900">
                        Total Standardized Fare
                      </span>
                      <span className="text-2xl font-extrabold text-navy-900 tabular-nums">
                        {formatINR(fareEstimate.total_fare)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-start gap-2 rounded-xl bg-slate-50 border border-slate-200 p-2.5 text-[11px] text-slate-600">
                    <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-navy-700" />
                    <span>
                      <strong>Estimation method:</strong>{' '}
                      {fareEstimate.estimation_method ||
                        `Haversine straight-line (${fareEstimate.straight_line_km} km) × ${fareEstimate.road_factor}x road factor`}{' '}
                      (authoritative fare locked server-side).
                    </span>
                  </div>
                </div>
              ) : (
                <p className="py-3 text-xs text-slate-500">
                  Select a pickup and drop point above (or tap the 1-Click CBS → JNNCE College
                  preset) to preview the exact fare breakdown.
                </p>
              )}

              <button
                type="submit"
                disabled={!fareEstimate || submitting || (pickupOpt && dropOpt && pickupOpt.key === dropOpt.key)}
                className="btn-primary w-full py-3 text-sm"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Matching Verified Auto…
                  </>
                ) : (
                  <>
                    <Navigation className="h-4 w-4" />
                    Confirm Prepaid Booking
                    {fareEstimate ? ` • ${formatINR(fareEstimate.total_fare)}` : ''}
                  </>
                )}
              </button>

              <p className="text-center text-[11px] text-slate-500 flex items-center justify-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                Payment collected at stand/end of ride • Official PDF receipt included
              </p>
            </div>
          </form>

          {/* Live Map Preview */}
          <div className="lg:col-span-7 space-y-3 lg:sticky lg:top-20">
            <StandMap
              stands={stands}
              pickup={pickupOpt}
              drop={dropOpt}
              selectedStandId={pickupOpt?.standId}
              onSelectStand={(stand) => {
                const match = locationOptions.find((o) => Number(o.standId) === Number(stand.id));
                if (match) setPickupKey(match.key);
              }}
              height="560px"
              showRoute={true}
              hideUnrelatedStands={Boolean(pickupOpt && dropOpt)}
            />
            <p className="text-[11px] text-slate-500 text-center">
              Click any auto stand marker on the map to set it as your pickup point.
            </p>
          </div>
        </div>
      </div>
    </Layout>
  );
}
