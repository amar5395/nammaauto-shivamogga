/**
 * StandMap props:
 * - stands?: Array<{id, name, area, lat, lng, is_prepaid, available_autos, operating_hours, capacity}>
 * - pickup?: {name?, lat, lng} | null
 * - drop?: {name?, lat, lng} | null
 * - selectedStandId?: number | null
 * - onSelectStand?: (stand) => void
 * - height?: string (CSS height, default '380px')
 * - showRoute?: boolean (draw polyline between pickup & drop, default true)
 * - className?: string
 */
import React, { useEffect, useMemo } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { SHIVAMOGGA_CENTER, cn } from '../lib/format';

function createStandIcon(isPrepaid, isSelected, availableCount) {
  const bg = isSelected ? '#f59e0b' : isPrepaid ? '#0f2942' : '#475569';
  const border = isSelected ? '#0f2942' : '#ffffff';
  const textColor = isSelected ? '#0f2942' : '#ffffff';
  const size = isSelected ? 36 : 30;
  const label = availableCount !== undefined && availableCount !== null ? availableCount : 'A';

  return L.divIcon({
    className: 'custom-stand-marker',
    html: `<div style="
      width:${size}px;height:${size}px;border-radius:9999px;
      background:${bg};border:2.5px solid ${border};color:${textColor};
      display:flex;align-items:center;justify-content:center;
      font-weight:800;font-size:${isSelected ? 13 : 11}px;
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
  const letter = isPickup ? 'P' : 'D';
  return L.divIcon({
    className: 'custom-point-marker',
    html: `<div style="
      width:32px;height:32px;border-radius:9999px;
      background:${color};border:3px solid #ffffff;color:#ffffff;
      display:flex;align-items:center;justify-content:center;
      font-weight:800;font-size:13px;
      box-shadow:0 4px 12px rgba(0,0,0,0.35);
    ">${letter}</div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    popupAnchor: [0, -16],
  });
}

function FitBoundsController({ stands, pickup, drop, selectedStandId }) {
  const map = useMap();

  useEffect(() => {
    const pts = [];
    if (pickup?.lat && pickup?.lng) pts.push([Number(pickup.lat), Number(pickup.lng)]);
    if (drop?.lat && drop?.lng) pts.push([Number(drop.lat), Number(drop.lng)]);

    if (pts.length === 2) {
      map.fitBounds(L.latLngBounds(pts), { padding: [50, 50], maxZoom: 14 });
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
  }, [map, pickup?.lat, pickup?.lng, drop?.lat, drop?.lng, selectedStandId, stands?.length]);

  return null;
}

export default function StandMap({
  stands = [],
  pickup = null,
  drop = null,
  selectedStandId = null,
  onSelectStand,
  height = '380px',
  showRoute = true,
  className,
}) {
  const pickupIcon = useMemo(() => createPointIcon('pickup'), []);
  const dropIcon = useMemo(() => createPointIcon('drop'), []);

  const routeLine = useMemo(() => {
    if (!showRoute || !pickup?.lat || !pickup?.lng || !drop?.lat || !drop?.lng) return null;
    return [
      [Number(pickup.lat), Number(pickup.lng)],
      [Number(drop.lat), Number(drop.lng)],
    ];
  }, [showRoute, pickup?.lat, pickup?.lng, drop?.lat, drop?.lng]);

  return (
    <div
      className={cn(
        'relative w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-card',
        className
      )}
      style={{ height }}
    >
      <MapContainer
        center={SHIVAMOGGA_CENTER}
        zoom={12}
        scrollWheelZoom={true}
        className="h-full w-full"
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <FitBoundsController
          stands={stands}
          pickup={pickup}
          drop={drop}
          selectedStandId={selectedStandId}
        />

        {stands.map((stand) => {
          const lat = Number(stand.lat);
          const lng = Number(stand.lng);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
          const isSelected = Number(selectedStandId) === Number(stand.id);
          return (
            <Marker
              key={stand.id}
              position={[lat, lng]}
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

        {pickup?.lat && pickup?.lng && (
          <Marker position={[Number(pickup.lat), Number(pickup.lng)]} icon={pickupIcon}>
            <Popup>
              <div className="text-xs">
                <p className="font-bold text-emerald-700">Pickup Point</p>
                <p className="text-slate-800">{pickup.name || 'Selected Pickup'}</p>
              </div>
            </Popup>
          </Marker>
        )}

        {drop?.lat && drop?.lng && (
          <Marker position={[Number(drop.lat), Number(drop.lng)]} icon={dropIcon}>
            <Popup>
              <div className="text-xs">
                <p className="font-bold text-red-700">Drop Point</p>
                <p className="text-slate-800">{drop.name || 'Selected Destination'}</p>
              </div>
            </Popup>
          </Marker>
        )}

        {routeLine && (
          <Polyline
            positions={routeLine}
            pathOptions={{
              color: '#0f2942',
              weight: 4,
              dashArray: '8 8',
              opacity: 0.85,
            }}
          />
        )}
      </MapContainer>

      {/* Small legend pill */}
      <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-[400] flex flex-wrap items-center gap-2.5 rounded-xl border border-slate-200 bg-white/95 px-3 py-1.5 text-[11px] font-medium text-slate-700 shadow-sm backdrop-blur">
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-full bg-navy-900" />
          Prepaid Stand
        </span>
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
      </div>
    </div>
  );
}
