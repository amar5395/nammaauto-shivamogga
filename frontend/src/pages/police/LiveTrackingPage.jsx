import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Radio,
  Car,
  Users,
  RefreshCw,
  Navigation,
  MapPin,
  Phone,
  AlertTriangle,
  Play,
  Pause,
  ArrowLeft,
  ShieldCheck,
  Clock,
  LocateFixed,
} from 'lucide-react';
import Layout from '../../components/Layout';
import StatusBadge from '../../components/StatusBadge';
import LoadingSpinner from '../../components/LoadingSpinner';
import EmptyState from '../../components/EmptyState';
import api from '../../lib/api';
import { useLiveEvents } from '../../lib/ws';
import { useToast } from '../../lib/toast';
import {
  SHIVAMOGGA_CENTER,
  formatINR,
  formatTimeAgo,
  humanizeLabel,
} from '../../lib/format';

function createAutoIcon(onTrip, selected) {
  const bg = onTrip ? '#f59e0b' : '#10b981';
  const ring = onTrip ? 'rgba(245,158,11,0.42)' : 'rgba(16,185,129,0.36)';
  const size = selected ? 40 : 34;
  return L.divIcon({
    className: 'custom-live-auto-marker',
    html: `<div style="position:relative;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;">
      <span style="position:absolute;inset:-4px;border-radius:9999px;background:${ring};animation:turbo-ring 1.8s cubic-bezier(0,0,0.2,1) infinite;"></span>
      <div style="position:relative;z-index:2;width:${size}px;height:${size}px;border-radius:9999px;background:${bg};border:3px solid ${selected ? '#0f2942' : '#ffffff'};color:#091a2b;display:flex;align-items:center;justify-content:center;font-size:${selected ? 11 : 10}px;font-weight:900;box-shadow:0 6px 14px rgba(9,26,43,0.4);">
        ${onTrip ? 'TRIP' : 'OK'}
      </div>
    </div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2],
  });
}

function createPinIcon(kind) {
  const isPickup = kind === 'pickup';
  const bg = isPickup ? '#059669' : '#dc2626';
  return L.divIcon({
    className: 'custom-trip-pin',
    html: `<div style="width:24px;height:24px;border-radius:9999px;background:${bg};border:2px solid #ffffff;color:#ffffff;display:flex;align-items:center;justify-content:center;font-weight:900;font-size:10px;box-shadow:0 4px 10px rgba(0,0,0,0.32);">${isPickup ? 'P' : 'D'}</div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}

function TrackingMapController({ focusPoint, points }) {
  const map = useMap();
  const fittedRef = useRef(false);

  useEffect(() => {
    setTimeout(() => map.invalidateSize(), 150);
  }, [map]);

  useEffect(() => {
    if (focusPoint) {
      map.flyTo([focusPoint.lat, focusPoint.lng], 15, { duration: 0.7 });
      return;
    }
    if (!fittedRef.current && points.length > 0) {
      const bounds = L.latLngBounds(points.map((p) => [p.lat, p.lng]));
      map.fitBounds(bounds.pad(0.28), { maxZoom: 15 });
      fittedRef.current = true;
    }
  }, [map, focusPoint, points]);

  return null;
}

export default function LiveTrackingPage() {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filterMode, setFilterMode] = useState('all'); // 'all' | 'on_trip' | 'idle'
  const [selectedDriverId, setSelectedDriverId] = useState(null);
  const [focusPoint, setFocusPoint] = useState(null);
  const [simulating, setSimulating] = useState(false);
  const simRef = useRef(null);

  const loadTracking = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await api.get('/api/police/live-tracking');
      setData(res);
    } catch (err) {
      toast.error(err.message || 'Failed to load live tracking data');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [toast]);

  useEffect(() => {
    loadTracking(false);
  }, [loadTracking]);

  const handleWsEvent = useCallback(
    (evt) => {
      if (!evt?.type) return;
      if (evt.type === 'driver_location_updated' && evt.payload?.driver_id) {
        setData((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            online_autos: (prev.online_autos || []).map((a) =>
              a.driver_id === evt.payload.driver_id
                ? {
                    ...a,
                    lat: Number(evt.payload.lat),
                    lng: Number(evt.payload.lng),
                    updated_at: evt.payload.updated_at || a.updated_at,
                  }
                : a
            ),
          };
        });
      } else if (
        ['booking_created', 'trip_updated', 'driver_status'].includes(evt.type)
      ) {
        loadTracking(true);
      }
    },
    [loadTracking]
  );

  const { connected } = useLiveEvents(handleWsEvent, true);

  // Demo movement simulator (clearly marked simulated telemetry for live judging)
  useEffect(() => {
    if (!simulating) {
      if (simRef.current) {
        clearInterval(simRef.current);
        simRef.current = null;
      }
      return undefined;
    }

    simRef.current = setInterval(() => {
      setData((prev) => {
        if (!prev?.online_autos?.length) return prev;
        const nextAutos = prev.online_autos.map((a) => {
          let nextLat = a.lat;
          let nextLng = a.lng;
          if (a.active_trip?.drop_lat && a.active_trip?.drop_lng) {
            const targetLat = a.active_trip.status === 'in_progress'
              ? a.active_trip.drop_lat
              : a.active_trip.pickup_lat;
            const targetLng = a.active_trip.status === 'in_progress'
              ? a.active_trip.drop_lng
              : a.active_trip.pickup_lng;
            nextLat = a.lat + (targetLat - a.lat) * 0.16;
            nextLng = a.lng + (targetLng - a.lng) * 0.16;
          } else {
            nextLat = a.lat + (Math.random() - 0.5) * 0.0014;
            nextLng = a.lng + (Math.random() - 0.5) * 0.0014;
          }
          return {
            ...a,
            lat: Number(nextLat.toFixed(6)),
            lng: Number(nextLng.toFixed(6)),
            updated_at: new Date().toISOString(),
          };
        });
        // Persist first auto movement quietly so real WS updates fire across tabs
        const sample = nextAutos[0];
        if (sample) {
          api.post('/api/driver/location', {
            driver_id: sample.driver_id,
            lat: sample.lat,
            lng: sample.lng,
          }).catch(() => {});
        }
        return { ...prev, online_autos: nextAutos };
      });
    }, 2800);

    return () => {
      if (simRef.current) {
        clearInterval(simRef.current);
        simRef.current = null;
      }
    };
  }, [simulating]);

  const summary = data?.summary || {};
  const onlineAutos = data?.online_autos || [];
  const activeTrips = data?.active_trips || [];

  const filteredAutos = useMemo(() => {
    if (filterMode === 'on_trip') return onlineAutos.filter((a) => a.on_trip);
    if (filterMode === 'idle') return onlineAutos.filter((a) => !a.on_trip);
    return onlineAutos;
  }, [onlineAutos, filterMode]);

  const allPoints = useMemo(() => {
    const pts = onlineAutos.map((a) => ({ lat: a.lat, lng: a.lng }));
    activeTrips.forEach((t) => {
      if (t.pickup_lat && t.pickup_lng) pts.push({ lat: t.pickup_lat, lng: t.pickup_lng });
      if (t.drop_lat && t.drop_lng) pts.push({ lat: t.drop_lat, lng: t.drop_lng });
    });
    return pts;
  }, [onlineAutos, activeTrips]);

  if (loading && !data) {
    return (
      <Layout title="Drivers Online Now — Live Tracking">
        <LoadingSpinner label="Loading live auto-rickshaw & customer trip tracking…" />
      </Layout>
    );
  }

  return (
    <Layout title="Drivers Online Now — Live Tracking">
      <div className="space-y-5">
        {/* Header */}
        <div className="hero-mesh-3d rounded-2xl p-5 sm:p-6 text-white shadow-elevated flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <Link
                to="/police"
                className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold text-slate-200 hover:bg-white/20 transition"
              >
                <ArrowLeft className="h-3 w-3" /> Command Center
              </Link>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 px-2.5 py-0.5 text-[11px] font-bold text-emerald-200">
                <span className={`h-2 w-2 rounded-full ${connected ? 'bg-emerald-400 animate-pulse' : 'bg-slate-400'}`} />
                {connected ? 'Live WebSocket Feed' : 'Reconnecting…'}
              </span>
              <span className="rounded-full bg-amber-500/20 border border-amber-400/30 px-2.5 py-0.5 text-[10px] font-bold text-amber-200">
                Simulated Demo GPS Telemetry
              </span>
            </div>
            <h1 className="mt-2 text-2xl sm:text-3xl font-extrabold tracking-tight">
              Drivers Online Now &amp; Live Trip Tracking
            </h1>
            <p className="mt-1 text-sm text-slate-300">
              Real-time monitoring of every online auto-rickshaw, active route, and registered customer trip across Shivamogga.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSimulating((v) => !v)}
              className={simulating ? 'btn-danger text-xs py-2 px-3.5' : 'btn-amber text-xs py-2 px-3.5'}
            >
              {simulating ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              {simulating ? 'Stop GPS Simulation' : 'Simulate Live Movement'}
            </button>
            <button
              type="button"
              onClick={() => loadTracking(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white hover:bg-white/20 transition"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {[
            { label: 'Online Autos', value: summary.total_online_drivers ?? onlineAutos.length, tone: 'text-sky-700', icon: Radio },
            { label: 'On Active Trip', value: summary.on_trip_drivers ?? 0, tone: 'text-amber-700', icon: Navigation },
            { label: 'Idle / Available', value: summary.idle_drivers ?? 0, tone: 'text-emerald-700', icon: Car },
            { label: 'Customer Trips', value: summary.active_trips ?? activeTrips.length, tone: 'text-navy-900', icon: Users },
            { label: 'Awaiting Driver', value: summary.awaiting_driver_trips ?? 0, tone: 'text-red-700', icon: Clock },
          ].map((k) => {
            const Icon = k.icon;
            return (
              <div key={k.label} className="civic-card-3d p-4 flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-navy-900">
                  <Icon className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{k.label}</p>
                  <p className={`text-2xl font-black tabular-nums leading-tight ${k.tone}`}>{k.value}</p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Interactive Live Map */}
        <div className="civic-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3 bg-slate-50/60">
            <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-slate-700">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-full bg-amber-500 border border-white shadow" /> On Trip
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-full bg-emerald-500 border border-white shadow" /> Idle / Available
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-full bg-emerald-700 text-white text-[8px] flex items-center justify-center font-black">P</span> Pickup
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded-full bg-red-600 text-white text-[8px] flex items-center justify-center font-black">D</span> Drop
              </span>
            </div>
            {focusPoint && (
              <button
                type="button"
                onClick={() => {
                  setFocusPoint(null);
                  setSelectedDriverId(null);
                }}
                className="text-xs font-bold text-navy-900 hover:underline"
              >
                Show All Autos
              </button>
            )}
          </div>

          <div className="h-[380px] sm:h-[430px] w-full">
            <MapContainer
              center={SHIVAMOGGA_CENTER}
              zoom={13}
              scrollWheelZoom
              style={{ height: '100%', width: '100%' }}
            >
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              <TrackingMapController focusPoint={focusPoint} points={allPoints} />

              {filteredAutos.map((auto) => (
                <React.Fragment key={auto.driver_id}>
                  <Marker
                    position={[auto.lat, auto.lng]}
                    icon={createAutoIcon(auto.on_trip, selectedDriverId === auto.driver_id)}
                    zIndexOffset={1000}
                    eventHandlers={{
                      click: () => setSelectedDriverId(auto.driver_id),
                    }}
                  >
                    <Popup>
                      <div className="text-xs space-y-1 min-w-[200px]">
                        <p className="font-extrabold text-navy-900">{auto.driver_name}</p>
                        <p className="font-mono font-bold text-amber-700">{auto.vehicle_reg_number || 'Unassigned Vehicle'}</p>
                        <p className="text-slate-600">Stand: {auto.stand_name}</p>
                        <p className="text-slate-600">Permit: <strong>{humanizeLabel(auto.permit_status)}</strong></p>
                        {auto.active_trip ? (
                          <div className="mt-1.5 border-t border-slate-200 pt-1.5 space-y-0.5">
                            <p className="font-bold text-emerald-700">ON TRIP • {auto.active_trip.trip_ref}</p>
                            <p>Customer: <strong>{auto.active_trip.passenger_name}</strong></p>
                            <p>{auto.active_trip.pickup_name} → {auto.active_trip.drop_name}</p>
                            <p className="font-bold">{formatINR(auto.active_trip.final_fare)} • {auto.active_trip.distance_km} km</p>
                          </div>
                        ) : (
                          <p className="font-bold text-emerald-700 pt-1">IDLE • Ready for dispatch</p>
                        )}
                      </div>
                    </Popup>
                  </Marker>

                  {auto.active_trip?.pickup_lat && auto.active_trip?.drop_lat && (
                    <>
                      <Polyline
                        positions={[
                          [auto.lat, auto.lng],
                          [auto.active_trip.pickup_lat, auto.active_trip.pickup_lng],
                          [auto.active_trip.drop_lat, auto.active_trip.drop_lng],
                        ]}
                        pathOptions={{ color: '#f59e0b', weight: 3.5, dashArray: '8 6', opacity: 0.9 }}
                      />
                      <Marker
                        position={[auto.active_trip.pickup_lat, auto.active_trip.pickup_lng]}
                        icon={createPinIcon('pickup')}
                      />
                      <Marker
                        position={[auto.active_trip.drop_lat, auto.active_trip.drop_lng]}
                        icon={createPinIcon('drop')}
                      />
                    </>
                  )}
                </React.Fragment>
              ))}
            </MapContainer>
          </div>
        </div>

        {/* Filter Pills */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-2xl bg-white border border-slate-200 p-1 shadow-sm gap-1">
            {[
              { id: 'all', label: `All Online (${onlineAutos.length})` },
              { id: 'on_trip', label: `On Trip (${onlineAutos.filter((a) => a.on_trip).length})` },
              { id: 'idle', label: `Idle (${onlineAutos.filter((a) => !a.on_trip).length})` },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterMode(f.id)}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                  filterMode === f.id
                    ? 'bg-navy-900 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-slate-500 flex items-center gap-1">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            Officer-authorized view • Customer details visible only to Traffic Police &amp; Admin
          </p>
        </div>

        {/* Online Auto-Rickshaws & On-Board Customer Trips Table */}
        <div className="civic-card overflow-hidden">
          <div className="border-b border-slate-100 px-5 py-3.5">
            <h2 className="text-base font-extrabold text-slate-900">
              Online Auto-Rickshaws On Board ({filteredAutos.length})
            </h2>
            <p className="text-xs text-slate-500">
              Every online driver, vehicle permit status, live GPS coordinates, and assigned customer trip.
            </p>
          </div>

          {filteredAutos.length === 0 ? (
            <EmptyState
              icon={Car}
              title="No online auto-rickshaws match this filter"
              description="Drivers appear here automatically as soon as they switch Online in the Driver Dashboard."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Driver &amp; Vehicle</th>
                    <th className="px-4 py-3">Status &amp; Permit</th>
                    <th className="px-4 py-3">Stand &amp; Coordinates</th>
                    <th className="px-4 py-3">On-Board Trip &amp; Registered Customer</th>
                    <th className="px-4 py-3 text-right">Locate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredAutos.map((auto) => (
                    <tr
                      key={auto.driver_id}
                      className={`hover:bg-slate-50 ${selectedDriverId === auto.driver_id ? 'bg-amber-50/60' : ''}`}
                    >
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-2.5">
                          <img
                            src={auto.photo_url}
                            alt={auto.driver_name}
                            className="h-9 w-9 rounded-xl border border-slate-200 object-cover shrink-0"
                          />
                          <div>
                            <div className="font-bold text-slate-900">{auto.driver_name}</div>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className="rounded bg-auto-100 border border-auto-300 px-1.5 py-0.5 font-mono text-[10px] font-bold text-navy-900">
                                {auto.vehicle_reg_number || 'Pending'}
                              </span>
                              <span className="text-[10px] text-slate-500">{auto.driver_code}</span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 space-y-1">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            auto.on_trip
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${auto.on_trip ? 'bg-amber-600' : 'bg-emerald-600'}`} />
                          {auto.on_trip ? 'ON TRIP' : 'IDLE ONLINE'}
                        </span>
                        <div>
                          <StatusBadge status={auto.permit_status} />
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-semibold text-slate-800 flex items-center gap-1">
                          <MapPin className="h-3 w-3 text-auto-500 shrink-0" />
                          {auto.stand_name}
                        </div>
                        <div className="font-mono text-[10px] text-slate-500 mt-0.5">
                          {auto.lat.toFixed(5)}, {auto.lng.toFixed(5)}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Updated {formatTimeAgo(auto.updated_at)}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        {auto.active_trip ? (
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono font-bold text-navy-900">{auto.active_trip.trip_ref}</span>
                              <StatusBadge status={auto.active_trip.status} />
                              {auto.active_trip.over_limit_flag && (
                                <span className="inline-flex items-center gap-0.5 rounded-full bg-red-100 px-1.5 py-0.5 text-[9px] font-extrabold text-red-700">
                                  <AlertTriangle className="h-2.5 w-2.5" /> &gt;10 km
                                </span>
                              )}
                            </div>
                            <div className="text-slate-800 font-semibold flex flex-wrap items-center gap-x-2">
                              <span>Customer: {auto.active_trip.passenger_name}</span>
                              {auto.active_trip.passenger_phone && (
                                <span className="inline-flex items-center gap-0.5 text-slate-500 font-mono text-[10px]">
                                  <Phone className="h-2.5 w-2.5" /> {auto.active_trip.passenger_phone}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-600">
                              {auto.active_trip.pickup_name} → {auto.active_trip.drop_name}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              <strong>{formatINR(auto.active_trip.final_fare)}</strong> • {auto.active_trip.distance_km} km
                              {Number(auto.active_trip.pickup_convenience_fee) > 0 && (
                                <span className="ml-1.5 rounded bg-sky-50 border border-sky-200 px-1 py-0.5 text-sky-800 font-semibold">
                                  +{formatINR(auto.active_trip.pickup_convenience_fee)} approach ({Math.round(auto.active_trip.pickup_approach_m)}m)
                                </span>
                              )}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400 italic">No active customer trip right now</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDriverId(auto.driver_id);
                            setFocusPoint({ lat: auto.lat, lng: auto.lng });
                            window.scrollTo({ top: 180, behavior: 'smooth' });
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-navy-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-navy-900 hover:bg-navy-50"
                        >
                          <LocateFixed className="h-3.5 w-3.5" />
                          Track
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* All Active Trips of Registered Customers */}
        <div className="civic-card overflow-hidden">
          <div className="border-b border-slate-100 px-5 py-3.5">
            <h2 className="text-base font-extrabold text-slate-900">
              Active Trips of Registered Customers ({activeTrips.length})
            </h2>
            <p className="text-xs text-slate-500">
              Includes both assigned trips and requests currently awaiting an available auto-rickshaw.
            </p>
          </div>

          {activeTrips.length === 0 ? (
            <EmptyState
              icon={Navigation}
              title="No active customer trips right now"
              description="New bookings from citizens appear here immediately via live WebSocket."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Trip Ref &amp; Status</th>
                    <th className="px-4 py-3">Registered Customer</th>
                    <th className="px-4 py-3">Route</th>
                    <th className="px-4 py-3">Assigned Auto</th>
                    <th className="px-4 py-3 text-right">Fare</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {activeTrips.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-mono font-bold text-navy-900">{t.trip_ref}</div>
                        <div className="mt-0.5"><StatusBadge status={t.status} /></div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-900">{t.passenger_name || 'Registered Citizen'}</div>
                        <div className="font-mono text-[10px] text-slate-500">{t.passenger_phone || '—'}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-800">{t.pickup_name} → {t.drop_name}</div>
                        <div className="text-[10px] text-slate-500">
                          {t.distance_km} km
                          {Number(t.pickup_convenience_fee) > 0 && ` • Approach fee: ${formatINR(t.pickup_convenience_fee)} (${Math.round(t.pickup_approach_m)}m)`}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {t.driver_name ? (
                          <div>
                            <div className="font-bold text-slate-800">{t.driver_name}</div>
                            <span className="font-mono text-[10px] text-amber-800">{t.vehicle_reg_number}</span>
                          </div>
                        ) : (
                          <span className="rounded-full bg-red-50 border border-red-200 px-2 py-0.5 text-[10px] font-bold text-red-700">
                            Awaiting Driver
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-extrabold text-navy-900 tabular-nums">
                        {formatINR(t.final_fare || t.estimated_fare)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
}
