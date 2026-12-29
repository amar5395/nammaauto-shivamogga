/**
 * PrintableQrCard props:
 * - title: string (e.g. 'Driver Identity Card' or 'Vehicle Identification Sticker')
 * - qrToken: string (used to render /api/qr/{qrToken}.png)
 * - driverName: string
 * - driverCode?: string
 * - vehicleRegNumber?: string
 * - vehicleType?: string
 * - standName?: string
 * - permitNumber?: string
 * - permitExpiry?: string
 * - status?: string
 * - photoUrl?: string
 * - showActions?: boolean (Print + Open Verify buttons, default true)
 * - variant?: 'driver' | 'vehicle'
 */
import React from 'react';
import { Link } from 'react-router-dom';
import { Printer, ExternalLink, ShieldCheck, Car } from 'lucide-react';
import StatusBadge from './StatusBadge';
import { formatDate } from '../lib/format';

export default function PrintableQrCard({
  title = 'Authorized Auto Verification Card',
  qrToken,
  driverName,
  driverCode,
  vehicleRegNumber,
  vehicleType,
  standName,
  permitNumber,
  permitExpiry,
  status = 'active',
  photoUrl,
  showActions = true,
  variant = 'driver',
}) {
  const qrSrc = qrToken ? `/api/qr/${encodeURIComponent(qrToken)}.png` : '';
  const verifyPath = qrToken ? `/verify/${encodeURIComponent(qrToken)}` : '/verify';
  const avatarSrc =
    photoUrl || (driverCode ? `/api/public/driver-photo/${encodeURIComponent(driverCode)}` : '');

  return (
    <div className="printable-area">
      <div className="hologram-strip civic-card-3d mx-auto w-full max-w-md overflow-hidden rounded-2xl border-2 border-navy-900 bg-white">
        {/* Header Band */}
        <div className="hero-mesh-3d px-5 py-3.5 text-white">
          <div className="relative z-10 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="icon-cube-3d h-9 w-9 bg-gradient-to-br from-amber-300 to-amber-500 text-navy-950">
                {variant === 'vehicle' ? <Car className="h-5 w-5" /> : <ShieldCheck className="h-5 w-5" />}
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-auto-300">
                  Shivamogga Traffic Police
                </p>
                <h3 className="text-sm font-extrabold leading-tight">NammaAuto {title}</h3>
              </div>
            </div>
            <StatusBadge status={status} />
          </div>
        </div>

        {/* Body */}
        <div className="p-5">
          <div className="flex flex-col sm:flex-row items-center gap-4">
            {/* Real QR Image */}
            <div className="flex flex-col items-center shrink-0">
              <div className="rounded-xl border-2 border-slate-200 bg-white p-2 shadow-sm">
                {qrSrc ? (
                  <img
                    src={qrSrc}
                    alt={`QR code for ${driverCode || vehicleRegNumber || qrToken}`}
                    className="h-32 w-32 object-contain"
                  />
                ) : (
                  <div className="flex h-32 w-32 items-center justify-center bg-slate-100 text-xs text-slate-400">
                    No QR Token
                  </div>
                )}
              </div>
              <span className="mt-1.5 font-mono text-[10px] font-semibold text-slate-500 break-all max-w-[140px] text-center">
                {qrToken || '—'}
              </span>
            </div>

            {/* Public Masked Details */}
            <div className="flex-1 min-w-0 text-center sm:text-left space-y-2">
              {variant === 'driver' && (
                <div className="flex items-center justify-center sm:justify-start gap-2.5">
                  {avatarSrc && (
                    <img
                      src={avatarSrc}
                      alt={driverName}
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                      className="h-11 w-11 rounded-full border-2 border-auto-400 object-cover bg-slate-100"
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-base font-extrabold text-slate-900 truncate">{driverName || '—'}</p>
                    {driverCode && (
                      <p className="font-mono text-xs font-semibold text-navy-700">{driverCode}</p>
                    )}
                  </div>
                </div>
              )}

              {vehicleRegNumber && (
                <div className="plate-3d inline-block rounded-lg px-3 py-1 font-mono text-sm font-black tracking-wider text-slate-900">
                  {vehicleRegNumber}
                </div>
              )}

              <dl className="grid grid-cols-1 gap-1 text-xs text-slate-600 pt-1">
                {variant === 'vehicle' && driverName && (
                  <div className="flex justify-between sm:justify-start gap-2">
                    <dt className="font-semibold text-slate-500">Assigned Driver:</dt>
                    <dd className="font-semibold text-slate-900">{driverName}</dd>
                  </div>
                )}
                {vehicleType && (
                  <div className="flex justify-between sm:justify-start gap-2">
                    <dt className="font-semibold text-slate-500">Vehicle:</dt>
                    <dd className="text-slate-800">{vehicleType}</dd>
                  </div>
                )}
                {standName && (
                  <div className="flex justify-between sm:justify-start gap-2">
                    <dt className="font-semibold text-slate-500">Home Stand:</dt>
                    <dd className="text-slate-800">{standName}</dd>
                  </div>
                )}
                {permitNumber && (
                  <div className="flex justify-between sm:justify-start gap-2">
                    <dt className="font-semibold text-slate-500">Permit:</dt>
                    <dd className="font-mono text-slate-800">{permitNumber}</dd>
                  </div>
                )}
                {permitExpiry && (
                  <div className="flex justify-between sm:justify-start gap-2">
                    <dt className="font-semibold text-slate-500">Valid Until:</dt>
                    <dd className="font-semibold text-slate-900">{formatDate(permitExpiry)}</dd>
                  </div>
                )}
              </dl>
            </div>
          </div>

          <div className="mt-4 rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-center text-[11px] text-slate-600">
            Scan with any phone camera to verify authorization live. No personal phone/address data is embedded in this QR code.
          </div>

          {showActions && (
            <div className="mt-4 flex flex-wrap gap-2 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="btn-primary flex-1"
              >
                <Printer className="h-4 w-4" />
                Print Card
              </button>
              <Link to={verifyPath} className="btn-secondary flex-1">
                <ExternalLink className="h-4 w-4" />
                Public Verify
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
