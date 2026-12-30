import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MapPin, Search, X, Loader2, Navigation, Crosshair, Map as MapIcon } from 'lucide-react';
import { cn } from '../lib/format';
import LocationPickerModal, { reverseGeocodePlace } from './LocationPickerModal';

/**
 * Typeable location autocomplete combining:
 * 1. Instant local Shivamogga stands & landmarks
 * 2. Debounced OpenStreetMap Nominatim search scoped to Shivamogga, Karnataka (graceful offline fallback)
 */
export default function LocationAutocomplete({
  label,
  placeholder = 'Type a stand, landmark, or area in Shivamogga…',
  options = [],
  value = null, // { key, name, area, lat, lng, type, standId } | null
  onChange,
  pinColor = 'text-emerald-600',
  required = false,
  id,
  allowMapPick = false,
  allowCurrentLocation = false,
  mapMode = 'pickup',
}) {
  const [query, setQuery] = useState(value?.name || '');
  const [open, setOpen] = useState(false);
  const [remoteResults, setRemoteResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [locating, setLocating] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const wrapperRef = useRef(null);
  const abortRef = useRef(null);

  const handleUseCurrentLocation = () => {
    if (!navigator?.geolocation) {
      setGpsError('Geolocation is not supported in this browser.');
      return;
    }
    setLocating(true);
    setGpsError('');
    setOpen(false);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const info = await reverseGeocodePlace(lat, lng, options);
        const picked = {
          key: `gps-${lat}-${lng}`,
          name: info.name || 'My Current Location',
          area: info.area || 'Shivamogga',
          lat,
          lng,
          type: 'current_location',
          standId: null,
        };
        setQuery(picked.name);
        setLocating(false);
        onChange(picked);
      },
      (err) => {
        setLocating(false);
        setGpsError(
          err?.code === 1
            ? 'Location permission blocked. Allow access or choose from map.'
            : 'Could not detect current location. Try choosing from map.'
        );
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
    );
  };

  // Keep input text in sync when parent changes selection (e.g. preset or swap)
  useEffect(() => {
    setQuery(value?.name || '');
  }, [value?.key, value?.name]);

  // Close dropdown on outside click
  useEffect(() => {
    const onDocClick = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Instant local fuzzy matches
  const localMatches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options.slice(0, 10);
    return options
      .filter((o) => {
        const hay = `${o.name} ${o.area || ''} ${o.type || ''}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 8);
  }, [options, query]);

  // Debounced live Nominatim lookup for any free-typed Shivamogga place
  useEffect(() => {
    const q = query.trim();
    if (!open || q.length < 3) {
      setRemoteResults([]);
      setSearching(false);
      return undefined;
    }
    // Skip remote query if input already matches the currently selected option verbatim
    if (value && value.name.toLowerCase() === q.toLowerCase()) {
      setRemoteResults([]);
      setSearching(false);
      return undefined;
    }

    const timer = setTimeout(async () => {
      if (abortRef.current) abortRef.current.abort();
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      setSearching(true);
      try {
        const searchText = q.toLowerCase().includes('shivamogga') || q.toLowerCase().includes('shimoga')
          ? `${q}, Karnataka`
          : `${q}, Shivamogga, Karnataka`;
        const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&addressdetails=1&q=${encodeURIComponent(
          searchText
        )}`;
        const resp = await fetch(url, {
          signal: ctrl.signal,
          headers: { Accept: 'application/json' },
        });
        if (!resp.ok) throw new Error('Geocoder unavailable');
        const data = await resp.json();
        const mapped = (Array.isArray(data) ? data : [])
          .filter((item) => item.lat && item.lon)
          .map((item) => {
            const parts = String(item.display_name || '').split(',').map((s) => s.trim());
            const shortName = item.name || parts[0] || q;
            const area = parts.slice(1, 3).join(', ') || 'Shivamogga';
            return {
              key: `osm-${item.place_id}`,
              name: shortName,
              area,
              lat: Number(item.lat),
              lng: Number(item.lon),
              type: 'map_place',
              standId: null,
            };
          })
          // Avoid duplicates matching local names
          .filter(
            (r) => !localMatches.some((lm) => lm.name.toLowerCase() === r.name.toLowerCase())
          );
        setRemoteResults(mapped);
      } catch (err) {
        if (err.name !== 'AbortError') setRemoteResults([]);
      } finally {
        if (!ctrl.signal.aborted) setSearching(false);
      }
    }, 380);

    return () => {
      clearTimeout(timer);
    };
  }, [query, open, value, localMatches]);

  const handleSelect = (opt) => {
    setQuery(opt.name);
    setOpen(false);
    setRemoteResults([]);
    onChange(opt);
  };

  const handleClear = () => {
    setQuery('');
    setRemoteResults([]);
    setOpen(true);
    onChange(null);
  };

  return (
    <div ref={wrapperRef} className="relative">
      {label && (
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
          <label htmlFor={id} className="label-text mb-0 flex items-center gap-1.5">
            <MapPin className={cn('h-3.5 w-3.5', pinColor)} />
            {label}
            {value?.type === 'map_place' && (
              <span className="rounded-full bg-sky-50 border border-sky-200 px-2 py-0.5 text-[9px] font-bold text-sky-700 normal-case">
                Searched
              </span>
            )}
            {value?.type === 'map_pin' && (
              <span className="rounded-full bg-violet-50 border border-violet-200 px-2 py-0.5 text-[9px] font-bold text-violet-700 normal-case">
                Map Pin
              </span>
            )}
            {value?.type === 'current_location' && (
              <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[9px] font-bold text-emerald-700 normal-case">
                GPS Live
              </span>
            )}
          </label>
          {(allowCurrentLocation || allowMapPick) && (
            <div className="flex items-center gap-1.5">
              {allowCurrentLocation && (
                <button
                  type="button"
                  onClick={handleUseCurrentLocation}
                  disabled={locating}
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800 hover:bg-emerald-100 transition disabled:opacity-60"
                  title="Detect my current GPS location"
                >
                  {locating ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Crosshair className="h-3 w-3" />
                  )}
                  {locating ? 'Locating…' : 'Use My Location'}
                </button>
              )}
              {allowMapPick && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    setGpsError('');
                    setMapOpen(true);
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[10px] font-bold text-sky-800 hover:bg-sky-100 transition"
                  title="Choose location directly from the map"
                >
                  <MapIcon className="h-3 w-3" />
                  Choose from Map
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {gpsError && (
        <p className="mb-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[10px] font-medium text-amber-900">
          {gpsError}
        </p>
      )}

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
        <input
          id={id}
          type="text"
          value={query}
          required={required && !value}
          autoComplete="off"
          placeholder={placeholder}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            const next = e.target.value;
            setQuery(next);
            setOpen(true);
            if (value && next !== value.name) {
              onChange(null);
            }
          }}
          className="input-field pl-9 pr-9"
        />
        {query && (
          <button
            type="button"
            onClick={handleClear}
            title="Clear location"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div className="absolute left-0 right-0 z-40 mt-1.5 max-h-64 overflow-y-auto rounded-2xl border border-slate-200 bg-white shadow-xl">
          {(allowCurrentLocation || allowMapPick) && (
            <div className="flex flex-wrap gap-1.5 border-b border-slate-100 bg-slate-50/70 p-2">
              {allowCurrentLocation && (
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleUseCurrentLocation();
                  }}
                  className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-emerald-800 hover:bg-emerald-50 transition"
                >
                  <Crosshair className="h-3.5 w-3.5 text-emerald-600" />
                  Use My Current Location
                </button>
              )}
              {allowMapPick && (
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setOpen(false);
                    setGpsError('');
                    setMapOpen(true);
                  }}
                  className="flex-1 min-w-[140px] inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-sky-800 hover:bg-sky-50 transition"
                >
                  <MapIcon className="h-3.5 w-3.5 text-sky-600" />
                  Choose from Map
                </button>
              )}
            </div>
          )}
          {localMatches.length > 0 && (
            <div className="p-1.5">
              <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Shivamogga Stands &amp; Landmarks
              </p>
              {localMatches.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelect(opt);
                  }}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition hover:bg-navy-50',
                    value?.key === opt.key && 'bg-amber-50 border border-auto-200'
                  )}
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <MapPin
                      className={cn(
                        'h-3.5 w-3.5 shrink-0',
                        opt.type === 'stand' ? 'text-navy-900' : 'text-slate-400'
                      )}
                    />
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 truncate">{opt.name}</p>
                      {opt.area && (
                        <p className="text-[10px] text-slate-500 truncate">{opt.area}</p>
                      )}
                    </div>
                  </div>
                  <span
                    className={cn(
                      'shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase',
                      opt.type === 'stand'
                        ? 'bg-navy-900 text-auto-300'
                        : 'bg-slate-100 text-slate-600'
                    )}
                  >
                    {opt.type === 'stand' ? 'Stand' : 'Landmark'}
                  </span>
                </button>
              ))}
            </div>
          )}

          {searching && (
            <div className="flex items-center gap-2 border-t border-slate-100 px-3.5 py-2.5 text-xs text-slate-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-navy-700" />
              Searching Shivamogga map locations…
            </div>
          )}

          {!searching && remoteResults.length > 0 && (
            <div className="border-t border-slate-100 p-1.5">
              <p className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-sky-600 flex items-center gap-1">
                <Navigation className="h-3 w-3" />
                Live Map Results (Shivamogga)
              </p>
              {remoteResults.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelect(opt);
                  }}
                  className="flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs hover:bg-sky-50 transition"
                >
                  <div className="min-w-0 flex items-center gap-2">
                    <MapPin className="h-3.5 w-3.5 shrink-0 text-sky-600" />
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 truncate">{opt.name}</p>
                      <p className="text-[10px] text-slate-500 truncate">{opt.area}</p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-sky-100 px-2 py-0.5 text-[9px] font-bold text-sky-800 uppercase">
                    Map
                  </span>
                </button>
              ))}
            </div>
          )}

          {!searching && localMatches.length === 0 && remoteResults.length === 0 && (
            <div className="px-3.5 py-3 text-xs text-slate-500">
              {query.trim().length < 3
                ? 'Keep typing (3+ letters) to search any place in Shivamogga…'
                : 'No exact match found. Try another area or pick directly on the map.'}
            </div>
          )}
        </div>
      )}

      {allowMapPick && (
        <LocationPickerModal
          open={mapOpen}
          onClose={() => setMapOpen(false)}
          mode={mapMode}
          initialValue={value}
          fallbackOptions={options}
          onConfirm={(picked) => {
            setQuery(picked.name);
            setGpsError('');
            onChange(picked);
          }}
        />
      )}
    </div>
  );
}
