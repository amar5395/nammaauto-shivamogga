import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  Lock,
  ExternalLink,
  CalendarClock,
  AlertTriangle,
  CheckCircle2,
  Printer,
} from 'lucide-react';
import Layout from '../../components/Layout';
import PrintableQrCard from '../../components/PrintableQrCard';
import LoadingSpinner from '../../components/LoadingSpinner';
import EmptyState from '../../components/EmptyState';
import { api } from '../../lib/api';
import { cn, daysUntil, formatDate } from '../../lib/format';

export default function DriverQrPage() {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get('/api/driver/me')
      .then((d) => setProfile(d))
      .catch(() => setProfile(null))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <Layout title="My QR ID & Vehicle Sticker">
        <LoadingSpinner fullPage label="Loading your verified QR credentials…" />
      </Layout>
    );
  }

  const drv = profile?.driver || profile;
  const veh = profile?.vehicle || null;

  if (!drv) {
    return (
      <Layout title="My QR ID & Vehicle Sticker">
        <EmptyState
          icon={ShieldCheck}
          title="No driver profile found"
          description="Sign in with a driver account to view and print your official NammaAuto QR cards."
        />
      </Layout>
    );
  }

  const expiryItems = [
    { label: 'Driving Licence', value: drv.license_expiry, ref: drv.license_number },
    {
      label: 'Auto Contract Permit',
      value: veh?.permit_expiry || profile?.permit?.valid_until,
      ref: veh?.permit_number || profile?.permit?.permit_number,
    },
    { label: 'Vehicle Insurance', value: veh?.insurance_expiry, ref: veh?.vehicle_reg_number },
    { label: 'Fitness Certificate (FC)', value: veh?.fc_expiry, ref: veh?.vehicle_reg_number },
  ];

  const publicPreviewToken = drv.qr_token || veh?.qr_token;

  return (
    <Layout title="My QR ID & Vehicle Sticker">
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-auto-600">
              Anti-Fraud Digital Identity
            </p>
            <h1 className="text-2xl font-extrabold text-slate-900">
              My QR ID Card &amp; Vehicle Sticker
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Display these printable QR codes inside your auto-rickshaw so passengers and Traffic
              Police can verify authorization instantly.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <button type="button" onClick={() => window.print()} className="btn-primary">
              <Printer className="h-4 w-4" />
              Print Page
            </button>
            {publicPreviewToken && (
              <Link
                to={`/verify/${encodeURIComponent(publicPreviewToken)}`}
                className="btn-emerald"
              >
                <ExternalLink className="h-4 w-4" />
                Public Verify Preview
              </Link>
            )}
          </div>
        </div>

        {/* Privacy Notice */}
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 flex items-start gap-3 no-print">
          <Lock className="h-5 w-5 text-emerald-700 shrink-0 mt-0.5" />
          <div className="text-xs text-emerald-900">
            <p className="font-extrabold">Privacy-First Opaque QR Technology</p>
            <p className="mt-0.5 leading-relaxed">
              Your QR code encodes <strong>only a random verification token</strong> linking to the
              live Shivamogga Traffic Police registry.{' '}
              <strong>Zero sensitive personal data (phone number, home address, full licence)</strong>{' '}
              is stored inside the QR image.
            </p>
          </div>
        </div>

        {/* Printable Cards Grid */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500 text-center no-print">
              Driver Identity Card (Carry / Lanyard)
            </p>
            <PrintableQrCard
              title="Driver Identity Card"
              qrToken={drv.qr_token}
              driverName={drv.full_name || profile?.user?.full_name}
              driverCode={drv.driver_code}
              vehicleRegNumber={veh?.vehicle_reg_number}
              vehicleType={veh?.vehicle_type}
              standName={drv.home_stand_name}
              permitNumber={veh?.permit_number}
              permitExpiry={veh?.permit_expiry}
              status={drv.registration_status}
              photoUrl={drv.photo_url}
              variant="driver"
            />
          </div>

          {veh && (
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 text-center no-print">
                Vehicle Windshield / Dashboard Sticker
              </p>
              <PrintableQrCard
                title="Vehicle Sticker"
                qrToken={veh.qr_token || drv.qr_token}
                driverName={drv.full_name || profile?.user?.full_name}
                driverCode={drv.driver_code}
                vehicleRegNumber={veh.vehicle_reg_number}
                vehicleType={`${veh.vehicle_type || 'Auto Rickshaw'} • ${veh.fuel_type || 'LPG'}`}
                standName={drv.home_stand_name}
                permitNumber={veh.permit_number}
                permitExpiry={veh.permit_expiry}
                status={veh.status || drv.registration_status}
                variant="vehicle"
              />
            </div>
          )}
        </div>

        {/* Compliance & Expiry Tracker */}
        <section className="civic-card p-5 no-print">
          <div className="flex items-center gap-2 mb-4">
            <CalendarClock className="h-5 w-5 text-navy-900" />
            <h2 className="text-base font-extrabold text-slate-900">
              Document &amp; Permit Validity Tracker
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {expiryItems.map((item) => {
              const days = daysUntil(item.value);
              const isExpired = days !== null && days < 0;
              const isSoon = days !== null && days >= 0 && days <= 30;
              return (
                <div
                  key={item.label}
                  className={cn(
                    'rounded-2xl border p-4 space-y-1.5',
                    isExpired
                      ? 'border-red-200 bg-red-50'
                      : isSoon
                        ? 'border-amber-200 bg-amber-50'
                        : 'border-emerald-200 bg-emerald-50/60'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-slate-800">{item.label}</p>
                    {isExpired || isSoon ? (
                      <AlertTriangle
                        className={cn(
                          'h-4 w-4 shrink-0',
                          isExpired ? 'text-red-600' : 'text-amber-600'
                        )}
                      />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                    )}
                  </div>
                  <p className="text-sm font-extrabold text-slate-900">
                    {formatDate(item.value)}
                  </p>
                  {item.ref && (
                    <p className="font-mono text-[10px] text-slate-600 truncate">{item.ref}</p>
                  )}
                  <p
                    className={cn(
                      'text-[11px] font-bold',
                      isExpired
                        ? 'text-red-700'
                        : isSoon
                          ? 'text-amber-800'
                          : 'text-emerald-700'
                    )}
                  >
                    {days === null
                      ? 'Date not recorded'
                      : isExpired
                        ? `Expired ${Math.abs(days)}d ago`
                        : `${days} days remaining`}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </Layout>
  );
}
