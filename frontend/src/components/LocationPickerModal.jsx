import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, TileLayer, Marker, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { X, Crosshair, MapPin, CheckCircle2, Loader2 } from 'lucide-react';
import { SHIVAMOGGA_CENTER } from '../lib/format';

function createPinIcon(mode) {
  const isPickup = mode === 'pickup';
  const top = isPickup ? '#10b981' : '#f59e0b';
  const bot = isPickup ? '#059669' : '#d97706';
  const label = isPickup ? 'P' : 'D';
  return L.divIcon({
    className: 'custom-picker-pin',
    html: `<div style="
      width:38px;height:38px;border-radius:9999px;
      background:linear-gradient(180deg,${top} 0%,${bot} 100%);
      border:3px solid #ffffff;color:${isPickup ? '#ffffff' : '#091a2b'};
      display:flex;align-items:center;justify-content:center;
      font-weight:900;font-size:15px;
      box-shadow:0 8px 20px rgba(9,26,43,0.42);
    ">${label}</div>`,
    iconSize: [38, 38],
    iconAnchor: [19, 19],
  });
}

export async function reverseGeocodePlace(lat, lng, fallbackOptions = []) {
  // Fast nearest known Shivamogga landmark/stand helper (used immediately or if offline)
  let nearest = null;
  let nearestDist = Infinity;
  for (const opt of fallbackOptions || []) {
    if (!Number.isFinite(opt?.lat) || !Number.isFinite(opt?.lng)) continue;
    const dLat = opt.lat - lat;
    const dLng = opt.lng - lng;
    const approxMeters = Math.hypot(dLat * 111320, dLng * 108000);
    if (approxMeters < nearestDist) {
      nearestDist = approxMeters;
      nearest = opt;
    }
  }
  if (nearest && nearestDist <= 180) {
    return {
      name: nearest.name,
      area: nearest.area || 'Shivamogga',
    };
  }

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3200);
    const resp = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
      { signal: ctrl.signal, headers: { Accept: 'application/json' } }
    );
    clearTimeout(timer);
    if (!resp.ok) throw new Error('Reverse geocode failed');
    const data = await resp.json();
    const addr = data?.address || {};
    const primary =
      data?.name ||
      addr.amenity ||
      addr.building ||
      addr.road ||
      addr.neighbourhood ||
      addr.suburb ||
      String(data?.display_name || '').split(',')[0]?.trim();
    const areaParts = [addr.suburb || addr.neighbourhood, addr.city || addr.town || 'Shivamogga'].filter(Boolean);
    if (primary) {
      return {
        name: primary,
        area: [...new Set(areaParts)].join(', ') || 'Shivamogga',
      };
    }
  } catch {
    // Graceful offline fallback below
  }

  if (nearest && nearestDist <= 1200) {
    return {
      name: `Near ${nearest.name}`,
      area: nearest.area || 'Shivamogga',
    };
  }
  return {
    name: `Pinned (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
    area: 'Shivamogga',
  };
}

function PickerMapEvents({ onPick }) {
  useMapEvents({
    click(e) {
      if (e?.latlng) {
        onPick(Number(e.latlng.lat.toFixed(6)), Number(e.latlng.lng.toFixed(6)));
      }
    },
  });
  return null;
}

function PickerMapView({ coords, open }) {
  const map = useMap();

  useEffect(() => {
    if (!open) return undefined;
    const t = setTimeout(() => map.invalidateSize(), 120);
    const t2 = setTimeout(() => map.invalidateSize(), 360);
    return () => {
      clearTimeout(t);
      clearTimeout(t2);
    };
  }, [map, open]);

  useEffect(() => {
    if (coords) {
      map.panTo([coords.lat, coords.lng], { animate: true });
    }
  }, [map, coords?.lat, coords?.lng]);

  return null;
}

export default function LocationPickerModal({
  open,
  onClose,
  mode = 'pickup',
  initialValue = null,
  fallbackOptions = [],
  onConfirm,
}) {
  const defaultCoords = useMemo(
    () =>
      initialValue && Number.isFinite(initialValue.lat) && Number.isFinite(initialValue.lng)
        ? { lat: initialValue.lat, lng: initialValue.lng }
        : Array.isArray(SHIVAMOGGA_CENTER)
        ? { lat: SHIVAMOGGA_CENTER[0], lng: SHIVAMOGGA_CENTER[1] }
        : { lat: SHIVAMOGGA_CENTER.lat, lng: SHIVAMOGGA_CENTER.lng },
    [initialValue]
  );

  const [coords, setCoords] = useState(defaultCoords);
  const [resolved, setResolved] = useState(
    initialValue ? { name: initialValue.name, area: initialValue.area || 'Shivamogga' } : null
  );
  const [resolving, setResolving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const markerRef = useRef(null);
  const pinIcon = useMemo(() => createPinIcon(mode), [mode]);

  useEffect(() => {
    if (open) {
      setCoords(defaultCoords);
      setGpsError('');
      setResolved(
        initialValue ? { name: initialValue.name, area: initialValue.area || 'Shivamogga' } : null
      );
      if (!initialValue) {
        setResolving(true);
        reverseGeocodePlace(defaultCoords.lat, defaultCoords.lng, fallbackOptions)
          .then((info) => setResolved(info))
          .finally(() => setResolving(false));
      }
    }
  }, [open, defaultCoords, initialValue, fallbackOptions]);

  const handlePickCoords = async (lat, lng) => {
    setCoords({ lat, lng });
    setGpsError('');
    setResolving(true);
    try {
      const info = await reverseGeocodePlace(lat, lng, fallbackOptions);
      setResolved(info);
    } finally {
      setResolving(false);
    }
  };

  const handleUseGps = () => {
    if (!navigator?.geolocation) {
      setGpsError('Geolocation is not supported by this browser.');
      return;
    }
    setLocating(true);
    setGpsError('');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        await handlePickCoords(lat, lng);
        setLocating(false);
      },
      (err) => {
        setLocating(false);
        setGpsError(
          err?.code === 1
            ? 'Location permission denied. Allow location access or click directly on the map.'
            : 'Unable to detect current location. Click directly on the map instead.'
        );
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 30000 }
    );
  };

  const handleConfirm = () => {
    const info = resolved || {
      name: `Pinned (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`,
      area: 'Shivamogga',
    };
    onConfirm({
      key: `pin-${coords.lat}-${coords.lng}`,
      name: info.name,
      area: info.area || 'Shivamogga',
      lat: coords.lat,
      lng: coords.lng,
      type: 'map_pin',
      standId: null,
    });
    onClose();
  };

  if (!open) return null;

  const isPickup = mode === 'pickup';

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-navy-950/65 p-3 sm:p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={isPickup ? 'Choose pickup location from map' : 'Choose destination from map'}
      onClick={onClose}
    >
      <div
        className="modal-pop-3d w-full max-w-2xl overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 bg-navy-900 px-5 py-3.5 text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl font-black text-sm ${
                isPickup ? 'bg-emerald-500 text-white' : 'bg-auto-500 text-navy-950'
              }`}
            >
              {isPickup ? 'P' : 'D'}
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold truncate">
                {isPickup ? 'Choose Pickup on Map' : 'Choose Destination on Map'}
              </h2>
              <p className="text-[11px] text-slate-300 truncate">
                Tap anywhere or drag the pin to select exact location
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
            aria-label="Close map picker"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Interactive Leaflet Map */}
        <div className="relative h-[340px] sm:h-[400px] w-full bg-slate-100">
          <MapContainer
            center={[coords.lat, coords.lng]}
            zoom={14}
            scrollWheelZoom
            style={{ height: '100%', width: '100%' }}
          >
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            <PickerMapView coords={coords} open={open} />
            <PickerMapEvents onPick={handlePickCoords} />
            <Marker
              position={[coords.lat, coords.lng]}
              icon={pinIcon}
              draggable
              ref={markerRef}
              eventHandlers={{
                dragend: () => {
                  const m = markerRef.current;
                  if (m) {
                    const ll = m.getLatLng();
                    handlePickCoords(Number(ll.lat.toFixed(6)), Number(ll.lng.toFixed(6)));
                  }
                },
              }}
            />
          </MapContainer>

          <button
            type="button"
            onClick={handleUseGps}
            disabled={locating}
            className="absolute right-3 top-3 z-[450] inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs font-bold text-navy-900 shadow-lg hover:bg-emerald-50 hover:border-emerald-300 transition disabled:opacity-60"
          >
            {locating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />
            ) : (
              <Crosshair className="h-3.5 w-3.5 text-emerald-600" />
            )}
            {locating ? 'Locating…' : 'Use Current GPS'}
          </button>
        </div>

        {/* Footer selection summary & confirm */}
        <div className="p-4 sm:p-5 space-y-3 border-t border-slate-200 bg-slate-50/70">
          {gpsError && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-900">
              {gpsError}
            </p>
          )}

          <div className="flex items-start gap-2.5 rounded-2xl border border-slate-200 bg-white px-3.5 py-2.5">
            <MapPin
              className={`h-4 w-4 shrink-0 mt-0.5 ${isPickup ? 'text-emerald-600' : 'text-auto-500'}`}
            />
            <div className="min-w-0 flex-1">
              {resolving ? (
                <p className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Finding street address…
                </p>
              ) : (
                <>
                  <p className="text-sm font-bold text-slate-900 truncate">
                    {resolved?.name || `Pinned (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)})`}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {resolved?.area || 'Shivamogga'} • {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}
                  </p>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5">
            <button type="button" onClick={onClose} className="btn-secondary py-2 px-4 text-xs sm:text-sm">
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={resolving}
              className={isPickup ? 'btn-emerald py-2 px-4 text-xs sm:text-sm' : 'btn-amber py-2 px-4 text-xs sm:text-sm'}
            >
              <CheckCircle2 className="h-4 w-4" />
              {isPickup ? 'Confirm Pickup Location' : 'Confirm Destination'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
