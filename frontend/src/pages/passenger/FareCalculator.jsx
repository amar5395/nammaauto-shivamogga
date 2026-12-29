import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Calculator,
  Sparkles,
  Clock,
  Briefcase,
  Moon,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Navigation,
  History,
  Info,
  ShieldCheck,
  ArrowUpDown,
  MousePointerClick,
  MapPin,
} from 'lucide-react';
import Layout from '../../components/Layout';
import StandMap from '../../components/StandMap';
import LoadingSpinner from '../../components/LoadingSpinner';
import { api } from '../../lib/api';
import { cn, formatDate, formatINR } from '../../lib/format';

export default function FareCalculator() {
  const [landmarks, setLandmarks] = useState([]);
  const [stands, setStands] = useState([]);
  const [currentRule, setCurrentRule] = useState(null);
  const [historyRules, setHistoryRules] = useState([]);
  const [loading, setLoading] = useState(true);

  const [pickupName, setPickupName] = useState('');
  const [dropName, setDropName] = useState('');
  const [customPickup, setCustomPickup] = useState(null);
  const [customDrop, setCustomDrop] = useState(null);
  const [mapMode, setMapMode] = useState('view'); // 'view' | 'pickup' | 'drop'
  const [waitMinutes, setWaitMinutes] = useState(0);
  const [luggageCount, setLuggageCount] = useState(0);
  const [isNight, setIsNight] = useState(false);

  const [estimate, setEstimate] = useState(null);
  const [showHistory, setShowHistory] = useState(false);

  const options = useMemo(() => {
    const map = new Map();
    landmarks.forEach((lm) => {
      map.set(String(lm.name).toLowerCase(), {
        name: lm.name,
        area: lm.area || '',
        lat: Number(lm.lat),
        lng: Number(lm.lng),
      });
    });
    stands.forEach((s) => {
      const k = String(s.name).toLowerCase();
      if (!map.has(k)) {
        map.set(k, {
          name: s.name,
          area: s.area || '',
          lat: Number(s.lat),
          lng: Number(s.lng),
        });
      }
    });
    return Array.from(map.values());
  }, [landmarks, stands]);

  const pickup = useMemo(
    () => customPickup || options.find((o) => o.name === pickupName) || null,
    [customPickup, options, pickupName]
  );
  const drop = useMemo(
    () => customDrop || options.find((o) => o.name === dropName) || null,
    [customDrop, options, dropName]
  );

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const [lmRes, stRes, curRes, histRes] = await Promise.allSettled([
          api.get('/api/stands/landmarks'),
          api.get('/api/stands'),
          api.get('/api/fares/current'),
          api.get('/api/fares/history'),
        ]);
        if (!active) return;

        const lmList =
          lmRes.status === 'fulfilled'
            ? Array.isArray(lmRes.value)
              ? lmRes.value
              : lmRes.value?.landmarks || lmRes.value?.items || []
            : [];
        const stList =
          stRes.status === 'fulfilled'
            ? Array.isArray(stRes.value)
              ? stRes.value
              : stRes.value?.stands || stRes.value?.items || []
            : [];
        setLandmarks(lmList);
        setStands(stList);

        if (curRes.status === 'fulfilled') setCurrentRule(curRes.value);
        if (histRes.status === 'fulfilled') {
          const hList = Array.isArray(histRes.value)
            ? histRes.value
            : histRes.value?.rules || histRes.value?.history || histRes.value?.items || [];
          setHistoryRules(hList);
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, []);

  const applyPreset = useCallback(() => {
    const cbs = options.find((o) => o.name.toLowerCase().includes('city bus stand'));
    const jnnce = options.find((o) => o.name.toLowerCase().includes('jnnce'));
    setCustomPickup(null);
    setCustomDrop(null);
    setMapMode('view');
    if (cbs) setPickupName(cbs.name);
    if (jnnce) setDropName(jnnce.name);
  }, [options]);

  const applyRailwayPreset = useCallback(() => {
    const cbs = options.find((o) => o.name.toLowerCase().includes('city bus stand'));
    const rly = options.find((o) => o.name.toLowerCase().includes('railway station'));
    setCustomPickup(null);
    setCustomDrop(null);
    setMapMode('view');
    if (cbs) setPickupName(cbs.name);
    if (rly) setDropName(rly.name);
  }, [options]);

  const handleSwap = () => {
    const nextPickup = pickup;
    const nextDrop = drop;
    if (customDrop) {
      setCustomPickup({ ...customDrop, name: customDrop.name === 'Custom Drop' ? 'Custom Pickup' : customDrop.name });
      setPickupName('');
    } else {
      setCustomPickup(null);
      setPickupName(nextDrop?.name || '');
    }
    if (customPickup) {
      setCustomDrop({ ...customPickup, name: customPickup.name === 'Custom Pickup' ? 'Custom Drop' : customPickup.name });
      setDropName('');
    } else {
      setCustomDrop(null);
      setDropName(nextPickup?.name || '');
    }
  };

  const handleMapClick = useCallback(
    ({ lat, lng }) => {
      if (mapMode === 'pickup') {
        const label = `Custom Pickup (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
        setCustomPickup({ name: label, area: 'Map Pin', lat, lng });
        setPickupName('');
        setMapMode('view');
      } else if (mapMode === 'drop') {
        const label = `Custom Drop (${lat.toFixed(4)}, ${lng.toFixed(4)})`;
        setCustomDrop({ name: label, area: 'Map Pin', lat, lng });
        setDropName('');
        setMapMode('view');
      }
    },
    [mapMode]
  );

  // Default to City Bus Stand -> JNNCE Campus Stand (5.20 km) on first load
  useEffect(() => {
    if (options.length > 0 && !pickupName && !dropName) {
      applyPreset();
    }
  }, [options, pickupName, dropName, applyPreset]);

  useEffect(() => {
    if (!pickup || !drop || pickup.name === drop.name) {
      setEstimate(null);
      return undefined;
    }
    let active = true;
    const t = setTimeout(async () => {
      try {
        const res = await api.post('/api/fares/calculate', {
          pickup_lat: pickup.lat,
          pickup_lng: pickup.lng,
          drop_lat: drop.lat,
          drop_lng: drop.lng,
          pickup_name: pickup.name,
          drop_name: drop.name,
          wait_minutes: Number(waitMinutes) || 0,
          luggage_count: Number(luggageCount) || 0,
          is_night: isNight,
        });
        if (active) setEstimate(res);
      } catch {
        if (active) setEstimate(null);
      }
    }, 180);

    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [pickup, drop, waitMinutes, luggageCount, isNight]);

  if (loading) {
    return (
      <Layout title="Fare Calculator">
        <LoadingSpinner fullPage label="Loading official Shivamogga tariff…" />
      </Layout>
    );
  }

  return (
    <Layout title="Standardized Fare Calculator">
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-wider text-auto-600">
              Public Tariff Transparency
            </p>
            <h1 className="text-2xl font-extrabold text-slate-900">
              Standardized Auto Fare Calculator
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Verify the official Shivamogga Traffic Police approved fare for any route before
              boarding or settling your ride.
            </p>
          </div>
          <div className="flex flex-wrap lg:flex-nowrap items-center gap-2 shrink-0">
            <button type="button" onClick={applyPreset} className="btn-amber whitespace-nowrap text-xs px-3.5 py-2">
              <Sparkles className="h-3.5 w-3.5" />
              CBS → JNNCE (5.2 km)
            </button>
            <button type="button" onClick={applyRailwayPreset} className="btn-emerald whitespace-nowrap text-xs px-3.5 py-2">
              CBS → Railway (1.2 km)
            </button>
            <Link to="/grievances?category=overcharging" className="btn-danger whitespace-nowrap text-xs px-3.5 py-2">
              <AlertTriangle className="h-3.5 w-3.5" />
              Report Overcharging
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Controls & Result */}
          <div className="lg:col-span-5 space-y-4">
            <div className="civic-card p-5 space-y-4">
              <h2 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                <Calculator className="h-5 w-5 text-navy-900" />
                Estimate Your Fare
              </h2>

              <div>
                <label className="label-text flex items-center justify-between">
                  <span>Pickup Location</span>
                  {customPickup && (
                    <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700 normal-case">
                      Map Pin Set
                    </span>
                  )}
                </label>
                <select
                  value={customPickup ? '__custom_pickup__' : pickupName}
                  onChange={(e) => {
                    if (e.target.value !== '__custom_pickup__') {
                      setCustomPickup(null);
                      setPickupName(e.target.value);
                    }
                  }}
                  className="input-field"
                >
                  <option value="">Select pickup…</option>
                  {customPickup && (
                    <option value="__custom_pickup__">{customPickup.name}</option>
                  )}
                  {options.map((o) => (
                    <option key={`p-${o.name}`} value={o.name}>
                      {o.name} {o.area ? `(${o.area})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Swap Pickup ↔ Drop */}
              <div className="flex items-center justify-center -my-1.5">
                <button
                  type="button"
                  onClick={handleSwap}
                  disabled={!pickup && !drop}
                  title="Swap Pickup and Drop"
                  className="btn-secondary rounded-full py-1.5 px-3.5 text-xs font-bold gap-1.5 disabled:opacity-40"
                >
                  <ArrowUpDown className="h-3.5 w-3.5 text-navy-900" />
                  Swap Pickup ↔ Drop
                </button>
              </div>

              <div>
                <label className="label-text flex items-center justify-between">
                  <span>Drop Destination</span>
                  {customDrop && (
                    <span className="rounded-full bg-red-50 border border-red-200 px-2 py-0.5 text-[10px] font-bold text-red-700 normal-case">
                      Map Pin Set
                    </span>
                  )}
                </label>
                <select
                  value={customDrop ? '__custom_drop__' : dropName}
                  onChange={(e) => {
                    if (e.target.value !== '__custom_drop__') {
                      setCustomDrop(null);
                      setDropName(e.target.value);
                    }
                  }}
                  className="input-field"
                >
                  <option value="">Select drop…</option>
                  {customDrop && (
                    <option value="__custom_drop__">{customDrop.name}</option>
                  )}
                  {options.map((o) => (
                    <option key={`d-${o.name}`} value={o.name}>
                      {o.name} {o.area ? `(${o.area})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="label-text flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    Waiting (min)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="180"
                    value={waitMinutes}
                    onChange={(e) => setWaitMinutes(e.target.value)}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="label-text flex items-center gap-1">
                    <Briefcase className="h-3 w-3" />
                    Luggage Count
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
              </div>

              <label className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 cursor-pointer">
                <span className="flex items-center gap-2 text-xs font-bold text-slate-800">
                  <Moon className="h-4 w-4 text-navy-900" />
                  Night Tariff ({currentRule?.night_start_hour ?? 22}:00 –{' '}
                  {currentRule?.night_end_hour ?? 5}:00)
                </span>
                <input
                  type="checkbox"
                  checked={isNight}
                  onChange={(e) => setIsNight(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-navy-900"
                />
              </label>
            </div>

            {estimate && (
              <div className="civic-card-3d overflow-hidden border-2 border-navy-900">
                <div className="hero-mesh-3d px-5 py-4 text-white flex items-center justify-between">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-wider text-auto-300">
                      Official Estimated Fare
                    </p>
                    <p className="mt-0.5 inline-block rounded-xl bg-white/10 px-3 py-1 border border-white/15 text-3xl font-extrabold tabular-nums shadow-inner backdrop-blur-sm">
                      {formatINR(estimate.total_fare)}
                    </p>
                  </div>
                  <div className="text-right text-xs">
                    <p className="font-bold text-white">{estimate.distance_km} km</p>
                    <p className="text-slate-300">~{estimate.est_duration_min} mins</p>
                    <span className="mt-1 inline-block rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-bold text-auto-300">
                      Rule v{estimate.fare_rule_version}
                    </span>
                  </div>
                </div>

                <div className="p-5 space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-600">Base Minimum Fare</span>
                    <span className="font-semibold">{formatINR(estimate.base_fare)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">
                      Extra Distance ({estimate.extra_distance_km} km)
                    </span>
                    <span className="font-semibold">{formatINR(estimate.distance_charge)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Waiting Charge</span>
                    <span className="font-semibold">{formatINR(estimate.waiting_charge)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Luggage Fee</span>
                    <span className="font-semibold">{formatINR(estimate.luggage_charge)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600">Prepaid Fee</span>
                    <span className="font-semibold">{formatINR(estimate.prepaid_fee)}</span>
                  </div>
                  {Number(estimate.night_surcharge || 0) > 0 && (
                    <div className="flex justify-between text-amber-800 font-semibold">
                      <span>Night Surcharge</span>
                      <span>+{formatINR(estimate.night_surcharge)}</span>
                    </div>
                  )}

                  <div className="flex items-start gap-2 rounded-xl bg-slate-50 border border-slate-200 p-2.5 text-[11px] text-slate-600 mt-2">
                    <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-navy-700" />
                    <span>
                      {estimate.estimation_method ||
                        `Straight-line ${estimate.straight_line_km} km × ${estimate.road_factor} road factor`}
                    </span>
                  </div>

                  {(estimate.exceeds_max_distance ||
                    Number(estimate.distance_km || 0) >
                      Number(estimate.max_distance_km ?? currentRule?.max_distance_km ?? 10)) && (
                    <div className="rounded-xl border-2 border-red-300 bg-red-50 p-3 text-red-900 space-y-1">
                      <p className="flex items-center gap-1.5 font-extrabold text-xs">
                        <AlertTriangle className="h-4 w-4 text-red-600 shrink-0" />
                        Over-Distance Warning: Exceeds{' '}
                        {estimate.max_distance_km ?? currentRule?.max_distance_km ?? 10} km Limit
                      </p>
                      <p className="text-[11px] leading-relaxed text-red-800">
                        Distance exceeds the maximum permitted limit by{' '}
                        <strong>
                          {(
                            Number(estimate.excess_distance_km) ||
                            Math.max(
                              0,
                              Number(estimate.distance_km || 0) -
                                Number(estimate.max_distance_km ?? currentRule?.max_distance_km ?? 10)
                            )
                          ).toFixed(2)}{' '}
                          km
                        </strong>
                        . A Traffic Police fine of{' '}
                        <strong>
                          {formatINR(
                            estimate.over_distance_fine ||
                              currentRule?.over_distance_fine_amount ||
                              500
                          )}
                        </strong>{' '}
                        is automatically flagged on completion.
                      </p>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2 pt-3">
                    <Link
                      to={`/book?pickup=${encodeURIComponent(pickup?.name || pickupName)}&drop=${encodeURIComponent(
                        drop?.name || dropName
                      )}`}
                      className="btn-primary flex-1"
                    >
                      <Navigation className="h-4 w-4" />
                      Book This Route
                    </Link>
                    <Link
                      to={`/grievances?category=overcharging&expected=${encodeURIComponent(
                        estimate.total_fare
                      )}`}
                      className="btn-secondary text-red-700 border-red-200 hover:bg-red-50"
                    >
                      <AlertTriangle className="h-4 w-4" />
                      Overcharged?
                    </Link>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Right Column: Interactive Map + Active Rule */}
          <div className="lg:col-span-7 space-y-5">
            <div className="civic-card-3d p-3 space-y-2.5">
              {/* Interactive Map Click Mode Toggle */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <div className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-slate-100 p-1 border border-slate-200/80">
                  {[
                    { id: 'view', label: 'View Route', icon: Navigation },
                    { id: 'pickup', label: 'Pick Start on Map', icon: MapPin },
                    { id: 'drop', label: 'Pick Drop on Map', icon: MousePointerClick },
                  ].map((mode) => {
                    const ModeIcon = mode.icon;
                    const active = mapMode === mode.id;
                    return (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() => setMapMode(mode.id)}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition whitespace-nowrap',
                          active
                            ? mode.id === 'pickup'
                              ? 'bg-emerald-600 text-white shadow-sm'
                              : mode.id === 'drop'
                                ? 'bg-red-600 text-white shadow-sm'
                                : 'bg-navy-900 text-white shadow-sm'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-white/70'
                        )}
                      >
                        <ModeIcon className="h-3.5 w-3.5" />
                        {mode.label}
                      </button>
                    );
                  })}
                </div>
                {mapMode !== 'view' && (
                  <span className="text-[11px] font-bold text-navy-900 animate-pulse">
                    Click anywhere on the map to place {mapMode === 'pickup' ? 'Pickup' : 'Drop'} pin
                  </span>
                )}
              </div>

              <div className={cn(mapMode !== 'view' && 'ring-2 ring-auto-500 rounded-2xl overflow-hidden')}>
                <StandMap
                  stands={stands}
                  pickup={pickup}
                  drop={drop}
                  height="400px"
                  showRoute={true}
                  hideUnrelatedStands={true}
                  onMapClick={mapMode !== 'view' ? handleMapClick : undefined}
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-slate-500">
                <span className="inline-flex items-center gap-1.5 font-medium">
                  <Info className="h-3.5 w-3.5 text-navy-700 shrink-0" />
                  Route est. • Click map to pick custom point • Swap anytime
                </span>
                {(customPickup || customDrop) && (
                  <button
                    type="button"
                    onClick={() => {
                      setCustomPickup(null);
                      setCustomDrop(null);
                      setMapMode('view');
                      applyPreset();
                    }}
                    className="font-bold text-navy-900 hover:underline"
                  >
                    Reset custom pins
                  </button>
                )}
              </div>
            </div>

            {currentRule && (
              <div className="civic-card-3d p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="h-5 w-5 text-emerald-600" />
                    <h2 className="text-base font-extrabold text-slate-900">
                      Current Approved Tariff: {currentRule.label}
                    </h2>
                  </div>
                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                    Active since {formatDate(currentRule.effective_from)}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  <div className="rounded-xl bg-slate-50 border border-slate-100 p-3">
                    <p className="text-slate-500">Minimum Fare</p>
                    <p className="mt-0.5 text-lg font-extrabold text-navy-900">
                      {formatINR(currentRule.minimum_fare)}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      First {currentRule.base_distance_km} km
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-100 p-3">
                    <p className="text-slate-500">Per Km Rate</p>
                    <p className="mt-0.5 text-lg font-extrabold text-navy-900">
                      {formatINR(currentRule.per_km_rate, 1)}
                    </p>
                    <p className="text-[11px] text-slate-400">After base distance</p>
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-100 p-3">
                    <p className="text-slate-500">Night Surcharge</p>
                    <p className="mt-0.5 text-lg font-extrabold text-amber-700">
                      +{currentRule.night_surcharge_pct}%
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {currentRule.night_start_hour}:00 – {currentRule.night_end_hour}:00
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-100 p-3">
                    <p className="text-slate-500">Waiting Charge</p>
                    <p className="mt-0.5 text-base font-extrabold text-slate-900">
                      {formatINR(currentRule.waiting_per_min, 1)}/min
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-100 p-3">
                    <p className="text-slate-500">Luggage Fee</p>
                    <p className="mt-0.5 text-base font-extrabold text-slate-900">
                      {formatINR(currentRule.luggage_fee)}/bag
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-100 p-3">
                    <p className="text-slate-500">Prepaid Fee</p>
                    <p className="mt-0.5 text-base font-extrabold text-slate-900">
                      {formatINR(currentRule.prepaid_fee)}
                    </p>
                  </div>
                </div>
                <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
                  <span className="inline-flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
                    Max Distance: {currentRule.max_distance_km ?? 10} km • Fine &gt;
                    {currentRule.max_distance_km ?? 10} km:{' '}
                    {formatINR(currentRule.over_distance_fine_amount ?? 500)}
                  </span>
                  <span className="text-[11px] text-amber-900">
                    Auto-flagged as Traffic Police violation upon trip completion
                  </span>
                </div>
                {currentRule.notes && (
                  <p className="mt-3 text-xs text-slate-500 italic">{currentRule.notes}</p>
                )}
              </div>
            )}

            {/* Expandable Historical Fare Revisions */}
            <div className="civic-card overflow-hidden">
              <button
                type="button"
                onClick={() => setShowHistory((prev) => !prev)}
                className="w-full flex items-center justify-between px-5 py-4 text-left hover:bg-slate-50 transition"
              >
                <div className="flex items-center gap-2.5">
                  <History className="h-5 w-5 text-navy-900" />
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Historical Fare Revisions ({historyRules.length})
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Public audit trail of past Shivamogga Traffic Police fare rules
                    </p>
                  </div>
                </div>
                {showHistory ? (
                  <ChevronUp className="h-5 w-5 text-slate-500" />
                ) : (
                  <ChevronDown className="h-5 w-5 text-slate-500" />
                )}
              </button>

              {showHistory && (
                <div className="border-t border-slate-200 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 uppercase tracking-wider text-[10px]">
                      <tr>
                        <th className="px-4 py-2.5">Version</th>
                        <th className="px-4 py-2.5">Label</th>
                        <th className="px-4 py-2.5">Min Fare</th>
                        <th className="px-4 py-2.5">Per Km</th>
                        <th className="px-4 py-2.5">Night %</th>
                        <th className="px-4 py-2.5">Effective</th>
                        <th className="px-4 py-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {historyRules.map((rule) => (
                        <tr key={rule.id || rule.version} className="hover:bg-slate-50/70">
                          <td className="px-4 py-2.5 font-mono font-bold text-navy-900">
                            v{rule.version}
                          </td>
                          <td className="px-4 py-2.5 font-medium text-slate-800">{rule.label}</td>
                          <td className="px-4 py-2.5 font-semibold">
                            {formatINR(rule.minimum_fare)} ({rule.base_distance_km}km)
                          </td>
                          <td className="px-4 py-2.5">{formatINR(rule.per_km_rate, 1)}</td>
                          <td className="px-4 py-2.5">+{rule.night_surcharge_pct}%</td>
                          <td className="px-4 py-2.5 text-slate-500">
                            {formatDate(rule.effective_from)}
                          </td>
                          <td className="px-4 py-2.5">
                            {rule.is_active ? (
                              <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                Active
                              </span>
                            ) : (
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                                Archived
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
}
