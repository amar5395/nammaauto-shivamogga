/**
 * StandMap props:
 * - stands?: Array<{id, name, area, lat, lng, is_prepaid, available_autos, operating_hours, capacity}>
 * - pickup?: {name?, lat, lng} | null
 * - drop?: {name?, lat, lng} | null
 * - selectedStandId?: number | null
 * - onSelectStand?: (stand) => void
 * - onMapClick?: ({ lat, lng }) => void
 * - hideUnrelatedStands?: boolean (when true & pickup+drop present, hides stand markers unless user toggles "Show Stands")
 * - height?: string (CSS height, default '380px')
 * - showRoute?: boolean (draw road-following polyline between pickup & drop, default true)
 * - className?: string
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, Layers, Route } from 'lucide-react';
import { SHIVAMOGGA_CENTER, cn } from '../lib/format';

function createStandIcon(isPrepaid, isSelected, availableCount) {
  const bg = isSelected ? '#f59e0b' : isPrepaid ? '#0f2942' : '#475569';
  const border = isSelected ? '#0f2942' : '#ffffff';
  const textColor = isSelected ? '#0f2942' : '#ffffff';
  const size = isSelected ? 34 : 28;
  const label = availableCount !== undefined && availableCount !== null ? availableCount : 'A';

  return L.divIcon({
    className: 'custom-stand-marker',
    html: `<div style="
      width:${size}px;height:${size}px;border-radius:9999px;
      background:${bg};border:2.5px solid ${border};color:${textColor};
      display:flex;align-items:center;justify-content:center;
      font-weight:800;font-size:${isSelected ? 12 : 10.5}px;
      box-shadow:0 4px 10px rgba(15,41,66,0.32);
    ">${label}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2],
  });
}

function createPointIcon(type) {
  const isPickup = type === 'pickup';
  const color = isPickup ? '#059669' : '#dc2626';
  const glow = isPickup ? 'rgba(5,150,105,0.38)' : 'rgba(220,38,38,0.38)';
  const letter = isPickup ? 'P' : 'D';
  return L.divIcon({
    className: 'custom-point-marker',
    html: `<div style="position:relative;width:36px;height:36px;display:flex;align-items:center;justify-content:center;">
      <span style="
        position:absolute;inset:-4px;border-radius:9999px;
        background:${glow};
        animation:turbo-ring 2s cubic-bezier(0,0,0.2,1) infinite;
      "></span>
      <div style="
        position:relative;z-index:2;
        width:36px;height:36px;border-radius:9999px;
        background:linear-gradient(180deg, ${isPickup ? '#10b981' : '#ef4444'} 0%, ${color} 100%);
        border:3px solid #ffffff;color:#ffffff;
        display:flex;align-items:center;justify-content:center;
        font-weight:900;font-size:14px;letter-spacing:0.02em;
        box-shadow:0 6px 16px rgba(0,0,0,0.38), inset 0 1px 0 rgba(255,255,255,0.45);
      ">${letter}</div>
    </div>`,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
    popupAnchor: [0, -20],
  });
}

function MapClickListener({ onMapClick }) {
  useMapEvents({
    click(e) {
      if (onMapClick && e?.latlng) {
        onMapClick({
          lat: Number(e.latlng.lat.toFixed(6)),
          lng: Number(e.latlng.lng.toFixed(6)),
        });
      }
    },
  });
  return null;
}

function MapController({ stands, pickup, drop, selectedStandId, routeCoords, recenterKey }) {
  const map = useMap();

  // Invalidate map size on mount and container resize so tiles never clip/stall
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        map.invalidateSize();
      } catch {
        // ignore
      }
    }, 120);
    const el = map.getContainer();
    let ro = null;
    if (typeof ResizeObserver !== 'undefined' && el) {
      ro = new ResizeObserver(() => {
        try {
          map.invalidateSize({ animate: false });
        } catch {
          // ignore
        }
      });
      ro.observe(el);
    }
    return () => {
      clearTimeout(timer);
      if (ro) ro.disconnect();
    };
  }, [map]);

  useEffect(() => {
    const pts = [];
    if (routeCoords && routeCoords.length >= 2) {
      pts.push(...routeCoords);
    } else {
      if (pickup?.lat && pickup?.lng) pts.push([Number(pickup.lat), Number(pickup.lng)]);
      if (drop?.lat && drop?.lng) pts.push([Number(drop.lat), Number(drop.lng)]);
    }

    if (pts.length >= 2) {
      map.fitBounds(L.latLngBounds(pts), { padding: [52, 52], maxZoom: 15 });
      return;
    }

    if (selectedStandId && stands?.length) {
      const target = stands.find((s) => Number(s.id) === Number(selectedStandId));
      if (target?.lat && target?.lng) {
        map.flyTo([Number(target.lat), Number(target.lng)], 14, { duration: 0.6 });
        return;
      }
    }

    if (pts.length === 1) {
      map.flyTo(pts[0], 13, { duration: 0.6 });
      return;
    }

    if (stands && stands.length > 0) {
      const standPts = stands
        .filter((s) => Number.isFinite(Number(s.lat)) && Number.isFinite(Number(s.lng)))
        .map((s) => [Number(s.lat), Number(s.lng)]);
      if (standPts.length >= 2) {
        map.fitBounds(L.latLngBounds(standPts), { padding: [40, 40], maxZoom: 13 });
      }
    }
  }, [map, pickup?.lat, pickup?.lng, drop?.lat, drop?.lng, selectedStandId, stands?.length, routeCoords?.length, recenterKey]);

  return null;
}

export default function StandMap({
  stands = [],
  pickup = null,
  drop = null,
  selectedStandId = null,
  onSelectStand,
  onMapClick,
  hideUnrelatedStands = false,
  height = '380px',
  showRoute = true,
  className,
}) {
  const pickupIcon = useMemo(() => createPointIcon('pickup'), []);
  const dropIcon = useMemo(() => createPointIcon('drop'), []);

  const hasBothPoints = Boolean(
    pickup?.lat && pickup?.lng && drop?.lat && drop?.lng
  );
  const [routeOnly, setRouteOnly] = useState(Boolean(hideUnrelatedStands));
  const [recenterKey, setRecenterKey] = useState(0);

  // Sync default when parent prop toggles
  useEffect(() => {
    setRouteOnly(Boolean(hideUnrelatedStands));
  }, [hideUnrelatedStands]);

  // Road-following geometry from public OSRM with in-memory cache + 3.5s AbortController timeout
  const routeCacheRef = useRef(new Map());
  const [roadCoords, setRoadCoords] = useState(null);
  const [isRoadGeometry, setIsRoadGeometry] = useState(false);

  useEffect(() => {
    if (!showRoute || !hasBothPoints) {
      setRoadCoords(null);
      setIsRoadGeometry(false);
      return undefined;
    }

    const pLat = Number(pickup.lat);
    const pLng = Number(pickup.lng);
    const dLat = Number(drop.lat);
    const dLng = Number(drop.lng);
    const cacheKey = `${pLat.toFixed(4)},${pLng.toFixed(4)}->${dLat.toFixed(4)},${dLng.toFixed(4)}`;

    const cached = routeCacheRef.current.get(cacheKey);
    if (cached) {
      setRoadCoords(cached);
      setIsRoadGeometry(true);
      return undefined;
    }

    // Immediate straight-line fallback while fetching
    setRoadCoords(null);
    setIsRoadGeometry(false);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);

    fetch(
      `https://router.project-osrm.org/route/v1/driving/${pLng},${pLat};${dLng},${dLat}?overview=full&geometries=geojson`,
      { signal: controller.signal }
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        const coords = data?.routes?.[0]?.geometry?.coordinates;
        if (Array.isArray(coords) && coords.length >= 2) {
          const latLngs = coords.map(([lng, lat]) => [lat, lng]);
          routeCacheRef.current.set(cacheKey, latLngs);
          setRoadCoords(latLngs);
          setIsRoadGeometry(true);
        }
      })
      .catch(() => {
        // Offline / timeout / CORS — silently fall back to dashed straight line
      })
      .finally(() => {
        clearTimeout(timeoutId);
      });

    return () => {
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [showRoute, hasBothPoints, pickup?.lat, pickup?.lng, drop?.lat, drop?.lng]);

  const straightLine = useMemo(() => {
    if (!showRoute || !hasBothPoints) return null;
    return [
      [Number(pickup.lat), Number(pickup.lng)],
      [Number(drop.lat), Number(drop.lng)],
    ];
  }, [showRoute, hasBothPoints, pickup?.lat, pickup?.lng, drop?.lat, drop?.lng]);

  const shouldHideStands = Boolean(showRoute && hasBothPoints && routeOnly);
  const visibleStands = shouldHideStands ? [] : stands;

  return (
    <div
      className={cn(
        'relative z-0 w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-card',
        onMapClick && 'cursor-crosshair',
        className
      )}
      style={{ height }}
    >
      <MapContainer
        center={SHIVAMOGGA_CENTER}
        zoom={12}
        scrollWheelZoom={true}
        className="h-full w-full z-0"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <MapClickListener onMapClick={onMapClick} />

        <MapController
          stands={stands}
          pickup={pickup}
          drop={drop}
          selectedStandId={selectedStandId}
          routeCoords={roadCoords}
          recenterKey={recenterKey}
        />

        {visibleStands.map((stand) => {
          const lat = Number(stand.lat);
          const lng = Number(stand.lng);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
          const isSelected = Number(selectedStandId) === Number(stand.id);
          return (
            <Marker
              key={stand.id}
              position={[lat, lng]}
              zIndexOffset={isSelected ? 300 : 100}
              icon={createStandIcon(stand.is_prepaid, isSelected, stand.available_autos)}
              eventHandlers={{
                click: () => {
                  if (onSelectStand) onSelectStand(stand);
                },
              }}
            >
              <Popup>
                <div className="min-w-[180px] text-xs leading-relaxed">
                  <p className="font-bold text-navy-900 text-sm">{stand.name}</p>
                  {stand.area && <p className="text-slate-500">{stand.area}</p>}
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {stand.is_prepaid ? (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                        Prepaid Booth
                      </span>
                    ) : (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                        Authorized Stand
                      </span>
                    )}
                    {stand.available_autos !== undefined && (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                        {stand.available_autos} autos available
                      </span>
                    )}
                  </div>
                  {stand.operating_hours && (
                    <p className="mt-1 text-[11px] text-slate-600">Hours: {stand.operating_hours}</p>
                  )}
                  {onSelectStand && (
                    <button
                      type="button"
                      onClick={() => onSelectStand(stand)}
                      className="mt-2 w-full rounded-lg bg-navy-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-navy-800"
                    >
                      Select This Stand
                    </button>
                  )}
                </div>
              </Popup>
            </Marker>
          );
        })}

        {/* Layered glowing road route polyline */}
        {roadCoords && isRoadGeometry ? (
          <>
            <Polyline
              positions={roadCoords}
              pathOptions={{
                color: '#f59e0b',
                weight: 10,
                opacity: 0.35,
                lineCap: 'round',
                lineJoin: 'round',
              }}
            />
            <Polyline
              positions={roadCoords}
              pathOptions={{
                color: '#0f2942',
                weight: 5,
                opacity: 0.94,
                lineCap: 'round',
                lineJoin: 'round',
              }}
            />
            <Polyline
              positions={roadCoords}
              pathOptions={{
                color: '#fbbf24',
                weight: 2,
                dashArray: '6 8',
                opacity: 0.9,
                lineCap: 'round',
              }}
            />
          </>
        ) : (
          straightLine && (
            <Polyline
              positions={straightLine}
              pathOptions={{
                color: '#0f2942',
                weight: 4,
                dashArray: '8 8',
                opacity: 0.85,
              }}
            />
          )
        )}

        {/* Pickup & Drop pins always on top (zIndexOffset 1000) */}
        {pickup?.lat && pickup?.lng && (
          <Marker
            position={[Number(pickup.lat), Number(pickup.lng)]}
            icon={pickupIcon}
            zIndexOffset={1000}
          >
            <Popup>
              <div className="text-xs">
                <p className="font-bold text-emerald-700">Pickup Point</p>
                <p className="text-slate-800">{pickup.name || 'Selected Pickup'}</p>
              </div>
            </Popup>
          </Marker>
        )}

        {drop?.lat && drop?.lng && (
          <Marker
            position={[Number(drop.lat), Number(drop.lng)]}
            icon={dropIcon}
            zIndexOffset={1000}
          >
            <Popup>
              <div className="text-xs">
                <p className="font-bold text-red-700">Drop Point</p>
                <p className="text-slate-800">{drop.name || 'Selected Destination'}</p>
              </div>
            </Popup>
          </Marker>
        )}
      </MapContainer>

      {/* Top-right Map Controls: Toggle Stands / Route Only + Recenter */}
      <div className="absolute right-2.5 top-2.5 z-[400] flex items-center gap-1.5">
        {hasBothPoints && showRoute && stands.length > 0 && (
          <button
            type="button"
            onClick={() => setRouteOnly((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/95 px-2.5 py-1.5 text-[11px] font-bold text-navy-900 shadow-md backdrop-blur transition hover:bg-navy-50"
            title={routeOnly ? 'Show all auto stands' : 'Show route only'}
          >
            {routeOnly ? <Layers className="h-3.5 w-3.5 text-auto-600" /> : <Route className="h-3.5 w-3.5 text-emerald-600" />}
            {routeOnly ? 'Show Stands' : 'Route Only'}
          </button>
        )}
        <button
          type="button"
          onClick={() => setRecenterKey((k) => k + 1)}
          className="inline-flex items-center gap-1 rounded-xl border border-slate-200/90 bg-white/95 px-2.5 py-1.5 text-[11px] font-bold text-navy-900 shadow-md backdrop-blur transition hover:bg-navy-50"
          title="Recenter / Fit Route"
          aria-label="Recenter map"
        >
          <Crosshair className="h-3.5 w-3.5 text-navy-800" />
          <span className="hidden sm:inline">{hasBothPoints ? 'Fit Route' : 'Recenter'}</span>
        </button>
      </div>

      {/* Bottom-left Compact Legend Pill */}
      <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-[400] flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200 bg-white/95 px-3 py-1.5 text-[11px] font-medium text-slate-700 shadow-md backdrop-blur">
        {!shouldHideStands && (
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-navy-900" />
            Prepaid Stand
          </span>
        )}
        {pickup && (
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
            Pickup
          </span>
        )}
        {drop && (
          <span className="inline-flex items-center gap-1">
            <span className="h-2.5 w-2.5 rounded-full bg-red-600" />
            Drop
          </span>
        )}
        {hasBothPoints && showRoute && (
          <span className="inline-flex items-center gap-1 font-semibold text-navy-900">
            <span className="h-1 w-3.5 rounded-full bg-navy-900" />
            {isRoadGeometry ? 'Road Route' : 'Est. Route'}
          </span>
        )}
      </div>
    </div>
  );
}
