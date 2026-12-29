import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  QrCode,
  Search,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  Clock,
  Star,
  Car,
  MapPin,
  Flag,
  Lock,
  ChevronDown,
  ChevronUp,
  FileText,
  ClipboardCheck,
  AlertOctagon,
  MessageSquareWarning,
  Ban,
} from 'lucide-react';
import Layout from '../../components/Layout';
import StatusBadge from '../../components/StatusBadge';
import Modal from '../../components/Modal';
import QrScannerModal, { extractQrToken } from '../../components/QrScannerModal';
import LoadingSpinner from '../../components/LoadingSpinner';
import Tilt3DCard from '../../components/Tilt3DCard';
import { useAuth } from '../../lib/auth';
import { useToast } from '../../lib/toast';
import { api } from '../../lib/api';
import { formatDate, formatINR, humanizeLabel } from '../../lib/format';

const BADGE_CONFIG = {
  ACTIVE: {
    wrap: 'bg-emerald-600 text-white',
    border: 'border-emerald-300',
    icon: ShieldCheck,
    title: 'VERIFIED & ACTIVE',
    desc: 'Authorized by Shivamogga Traffic Police with valid permit and active registration.',
  },
  EXPIRED: {
    wrap: 'bg-amber-600 text-white',
    border: 'border-amber-300',
    icon: Clock,
    title: 'EXPIRED PERMIT / LICENCE',
    desc: 'Registration or permit requires renewal. Proceed with caution or report mismatch.',
  },
  SUSPENDED: {
    wrap: 'bg-red-700 text-white',
    border: 'border-red-300',
    icon: Ban,
    title: 'SUSPENDED — DO NOT BOARD',
    desc: 'This driver or auto is currently suspended by Traffic Police enforcement.',
  },
  PENDING: {
    wrap: 'bg-amber-500 text-navy-950',
    border: 'border-amber-300',
    icon: AlertTriangle,
    title: 'PENDING POLICE APPROVAL',
    desc: 'Registration submitted but not yet approved by Shivamogga Traffic Police.',
  },
  UNAUTHORISED: {
    wrap: 'bg-red-800 text-white',
    border: 'border-red-400',
    icon: ShieldAlert,
    title: 'UNAUTHORISED / INVALID QR',
    desc: 'No matching authorized auto-rickshaw found in the official Shivamogga registry.',
  },
};

export default function VerifyPage() {
  const { token: routeToken } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const toast = useToast();
  const isOfficer = user?.role === 'police' || user?.role === 'admin';

  const [inputToken, setInputToken] = useState(routeToken || '');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [activeToken, setActiveToken] = useState(routeToken || '');

  // Quick demo tokens fetched from backend if available
  const [demoTokens, setDemoTokens] = useState([]);

  // Police details expansion
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [policeDetails, setPoliceDetails] = useState(null);

  // Report mismatch modal
  const [mismatchOpen, setMismatchOpen] = useState(false);
  const [mismatchForm, setMismatchForm] = useState({
    reporter_name: user?.full_name || '',
    reporter_phone: user?.phone || '',
    evidence_type: 'wrong_driver_photo',
    description: '',
  });
  const [submittingMismatch, setSubmittingMismatch] = useState(false);

  useEffect(() => {
    api
      .get('/api/auth/demo-accounts')
      .then((res) => {
        const list = Array.isArray(res) ? res : res?.accounts || res?.demo_accounts || [];
        const withTokens = list
          .filter((a) => a.qr_token || a.vehicle_qr_token || a.sample_qr_token)
          .map((a) => ({
            label: a.label || a.full_name || a.name,
            token: a.qr_token || a.sample_qr_token || a.vehicle_qr_token,
            status: a.driver_status || a.status || 'active',
          }));
        if (withTokens.length) setDemoTokens(withTokens);
      })
      .catch(() => {});
  }, []);

  const verifyToken = useCallback(async (tok) => {
    const clean = extractQrToken(tok);
    if (!clean) return;
    setActiveToken(clean);
    setInputToken(clean);
    setLoading(true);
    setDetailsOpen(false);
    setPoliceDetails(null);

    try {
      const data = await api.get(`/api/verify/${encodeURIComponent(clean)}`);
      setResult(data);
    } catch (err) {
      if (err?.status === 404) {
        setResult({
          verification_badge: 'UNAUTHORISED',
          qr_token: clean,
          message:
            err?.message ||
            'No authorized driver or vehicle matched this QR code in the Shivamogga Traffic Police registry.',
        });
      } else {
        setResult({
          verification_badge: 'UNAUTHORISED',
          qr_token: clean,
          message: err?.message || 'Verification failed.',
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (routeToken) {
      verifyToken(routeToken);
    }
  }, [routeToken, verifyToken]);

  const handleSearch = (e) => {
    e.preventDefault();
    const clean = extractQrToken(inputToken);
    if (!clean) {
      toast.warning('Please enter or scan a QR token first.');
      return;
    }
    navigate(`/verify/${encodeURIComponent(clean)}`);
  };

  const handleQrScanned = (scannedToken) => {
    navigate(`/verify/${encodeURIComponent(scannedToken)}`);
  };

  const togglePoliceDetails = async () => {
    if (detailsOpen) {
      setDetailsOpen(false);
      return;
    }
    if (!activeToken || !isOfficer) return;
    setDetailsOpen(true);
    if (policeDetails) return;
    setDetailsLoading(true);
    try {
      const d = await api.get(`/api/verify/${encodeURIComponent(activeToken)}/details`);
      setPoliceDetails(d);
    } catch (err) {
      toast.error(err?.message || 'Could not load full officer verification record.');
    } finally {
      setDetailsLoading(false);
    }
  };

  const handleReportMismatch = async (e) => {
    e.preventDefault();
    if (!mismatchForm.description.trim()) {
      toast.warning('Please describe the mismatch observed.');
      return;
    }
    setSubmittingMismatch(true);
    try {
      const res = await api.post(
        `/api/verify/${encodeURIComponent(activeToken || 'unknown')}/report-mismatch`,
        mismatchForm
      );
      toast.success(
        `Mismatch reported! Reference: ${res?.complaint_ref || res?.grievance?.complaint_ref || 'Logged'}`
      );
      setMismatchOpen(false);
      setMismatchForm((p) => ({ ...p, description: '' }));
    } catch (err) {
      toast.error(err?.message || 'Failed to submit mismatch report.');
    } finally {
      setSubmittingMismatch(false);
    }
  };

  const badgeKey = String(result?.verification_badge || 'UNAUTHORISED').toUpperCase();
  const badgeMeta = BADGE_CONFIG[badgeKey] || BADGE_CONFIG.UNAUTHORISED;
  const BadgeIcon = badgeMeta.icon;

  const photoUrl =
    result?.driver_photo_url ||
    result?.photo_url ||
    (result?.driver_code ? `/api/public/driver-photo/${encodeURIComponent(result.driver_code)}` : '');

  return (
    <Layout title="Public QR Auto Verification">
      <div className="mx-auto max-w-4xl space-y-6">
        {/* Search & Scan Header Card */}
        <div className="civic-card p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                <Lock className="h-3 w-3" />
                Privacy-Safe Verification (Zero PII inside QR)
              </span>
              <h1 className="mt-2 text-2xl font-extrabold text-navy-900">
                Verify Driver &amp; Auto-Rickshaw
              </h1>
              <p className="mt-0.5 text-sm text-slate-600">
                Scan the QR code sticker on any Shivamogga auto or enter the token manually.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="btn-amber px-5 py-3 shrink-0"
            >
              <QrCode className="h-5 w-5" />
              Scan QR Code
            </button>
          </div>

          <form onSubmit={handleSearch} className="mt-5 flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={inputToken}
                onChange={(e) => setInputToken(e.target.value)}
                placeholder="Paste verification token or URL (e.g. /verify/...)"
                className="input-field pl-10 font-mono text-xs sm:text-sm"
              />
            </div>
            <button type="submit" className="btn-primary px-6">
              Verify Now
            </button>
          </form>

          {/* Sample Demo Verification Buttons */}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Quick Demo Checks:
            </span>
            {demoTokens.length > 0
              ? demoTokens.map((d) => (
                  <button
                    key={d.token}
                    type="button"
                    onClick={() => navigate(`/verify/${encodeURIComponent(d.token)}`)}
                    className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 hover:border-navy-400 hover:bg-navy-50 transition"
                  >
                    {d.label}
                  </button>
                ))
              : [
                  { label: 'Active Driver (Ramesh)', token: 'NMA-DRV-4821-ACT' },
                  { label: 'Expiring Permit (Mahesh)', token: 'NMA-DRV-7732-EXP' },
                  { label: 'Suspended Demo (Kiran)', token: 'NMA-DRV-9045-SUS' },
                  { label: 'Pending Approval (Prakash)', token: 'NMA-DRV-3318-PND' },
                ].map((d) => (
                  <button
                    key={d.token}
                    type="button"
                    onClick={() => navigate(`/verify/${encodeURIComponent(d.token)}`)}
                    className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700 hover:border-navy-400 hover:bg-navy-50 transition"
                  >
                    {d.label}
                  </button>
                ))}
            <button
              type="button"
              onClick={() => navigate('/verify/UNAUTH-FAKE-999')}
              className="rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-semibold text-red-700 hover:bg-red-100 transition"
            >
              Unauthorised QR Test
            </button>
          </div>
        </div>

        {/* Loading */}
        {loading && (
          <div className="civic-card p-10">
            <LoadingSpinner label="Verifying token against Shivamogga Traffic Police registry…" />
          </div>
        )}

        {/* Verification Result */}
        {!loading && result && (
          <Tilt3DCard maxTilt={3} className={`civic-card-3d hologram-strip overflow-hidden border-2 ${badgeMeta.border}`}>
            {/* Status Banner */}
            <div className={`px-5 py-4 sm:px-6 ${badgeMeta.wrap}`}>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="flex items-center gap-3">
                  <BadgeIcon className="h-8 w-8 shrink-0" />
                  <div>
                    <p className="text-lg sm:text-xl font-black tracking-wide">{badgeMeta.title}</p>
                    <p className="text-xs sm:text-sm opacity-90">{result.message || badgeMeta.desc}</p>
                  </div>
                </div>
                <span className="self-start sm:self-center rounded-lg bg-black/20 px-2.5 py-1 font-mono text-[11px] font-semibold">
                  {result.qr_token || activeToken}
                </span>
              </div>
            </div>

            {badgeKey !== 'UNAUTHORISED' ? (
              <div className="p-5 sm:p-6 space-y-6">
                {/* Main Identity Block */}
                <div className="flex flex-col sm:flex-row items-center sm:items-start gap-5">
                  <div className="shrink-0">
                    {photoUrl ? (
                      <img
                        src={photoUrl}
                        alt={result.driver_name || result.full_name || 'Verified Driver'}
                        onError={(e) => {
                          e.currentTarget.style.display = 'none';
                        }}
                        className="h-28 w-28 rounded-2xl border-4 border-slate-100 object-cover shadow-md bg-slate-100"
                      />
                    ) : (
                      <div className="flex h-28 w-28 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
                        <Car className="h-10 w-10" />
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-w-0 text-center sm:text-left space-y-2">
                    <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                      <h2 className="text-2xl font-extrabold text-slate-900">
                        {result.driver_name || result.full_name || 'Registered Driver'}
                      </h2>
                      {result.driver_code && (
                        <span className="rounded-lg bg-navy-50 border border-navy-100 px-2.5 py-0.5 font-mono text-xs font-bold text-navy-900">
                          {result.driver_code}
                        </span>
                      )}
                    </div>

                    {result.vehicle_reg_number && (
                      <div className="plate-3d inline-flex items-center gap-2 rounded-xl px-3.5 py-1.5 font-mono text-base font-black tracking-wider text-slate-900">
                        {result.vehicle_reg_number}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-center sm:justify-start gap-4 pt-1 text-xs text-slate-600">
                      <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                        <Star className="h-4 w-4 fill-amber-400 text-amber-500" />
                        {result.rating_avg ? Number(result.rating_avg).toFixed(1) : 'New'} Rating
                      </span>
                      <span>
                        <strong>{result.total_trips ?? 0}</strong> verified trips
                      </span>
                      {result.active_since && <span>Active since {formatDate(result.active_since)}</span>}
                    </div>
                  </div>
                </div>

                {/* Public Masked Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {[
                    { label: 'Registration Status', value: <StatusBadge status={result.registration_status} /> },
                    { label: 'Permit Status', value: <StatusBadge status={result.permit_status} /> },
                    {
                      label: 'Permit Valid Until',
                      value: `${formatDate(result.permit_expiry)}${
                        result.permit_days_left !== undefined && result.permit_days_left !== null
                          ? result.permit_days_left < 0
                            ? ` (expired ${Math.abs(result.permit_days_left)}d ago)`
                            : ` (${result.permit_days_left}d left)`
                          : ''
                      }`,
                    },
                    { label: 'Vehicle Type & Fuel', value: `${result.vehicle_type || 'Auto-Rickshaw'} • ${result.fuel_type || 'LPG'}` },
                    { label: 'Home Stand', value: result.home_stand_name || 'Shivamogga City' },
                    { label: 'Masked Phone', value: result.masked_phone || 'Hidden for privacy' },
                    { label: 'Masked Licence', value: result.masked_license || 'Hidden for privacy' },
                  ].map((item) => (
                    <div key={item.label} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                        {item.label}
                      </p>
                      <div className="mt-1 text-sm font-bold text-slate-900">{item.value}</div>
                    </div>
                  ))}
                </div>

                {/* Public Actions */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setMismatchOpen(true)}
                      className="btn-danger py-2 px-4 text-xs sm:text-sm"
                    >
                      <Flag className="h-4 w-4" />
                      Report Photo / Auto Mismatch
                    </button>
                    <Link to="/book" className="btn-secondary py-2 px-4 text-xs sm:text-sm">
                      <MapPin className="h-4 w-4 text-navy-800" />
                      Book Prepaid Auto
                    </Link>
                  </div>

                  {isOfficer && (
                    <button
                      type="button"
                      onClick={togglePoliceDetails}
                      className="btn-primary py-2 px-4 text-xs sm:text-sm"
                    >
                      <ShieldCheck className="h-4 w-4 text-auto-400" />
                      Police Full Verification View
                      {detailsOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    </button>
                  )}
                </div>

                {/* Police / Admin Expanded View */}
                {isOfficer && detailsOpen && (
                  <div className="rounded-2xl border-2 border-navy-200 bg-navy-50/50 p-5 space-y-5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-extrabold uppercase tracking-wider text-navy-900 flex items-center gap-2">
                        <ShieldCheck className="h-4 w-4 text-navy-900" />
                        Authorized Officer View (Unmasked Compliance Dossier)
                      </h3>
                      <span className="rounded-full bg-navy-900 px-2.5 py-0.5 text-[10px] font-bold text-auto-300">
                        {user.role.toUpperCase()} ONLY
                      </span>
                    </div>

                    {detailsLoading ? (
                      <LoadingSpinner label="Loading unmasked officer dossier…" size="sm" />
                    ) : policeDetails ? (
                      <div className="space-y-4 text-xs">
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          <div className="rounded-xl bg-white p-3 border border-navy-100">
                            <p className="text-slate-500 font-semibold">Full Phone</p>
                            <p className="mt-0.5 font-mono font-bold text-slate-900">
                              {policeDetails.driver?.phone || policeDetails.phone || '—'}
                            </p>
                          </div>
                          <div className="rounded-xl bg-white p-3 border border-navy-100">
                            <p className="text-slate-500 font-semibold">Licence No. / Expiry</p>
                            <p className="mt-0.5 font-mono font-bold text-slate-900">
                              {policeDetails.driver?.license_number || policeDetails.license_number || '—'}
                            </p>
                            <p className="text-[11px] text-slate-500">
                              Exp: {formatDate(policeDetails.driver?.license_expiry || policeDetails.license_expiry)}
                            </p>
                          </div>
                          <div className="rounded-xl bg-white p-3 border border-navy-100">
                            <p className="text-slate-500 font-semibold">Address</p>
                            <p className="mt-0.5 font-semibold text-slate-900">
                              {policeDetails.driver?.address || policeDetails.address || '—'}
                            </p>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                          {/* Inspections */}
                          <div className="rounded-xl bg-white p-3.5 border border-navy-100">
                            <p className="flex items-center gap-1.5 font-bold text-navy-900 mb-2">
                              <ClipboardCheck className="h-4 w-4 text-emerald-600" />
                              Recent Inspections ({policeDetails.inspections?.length || 0})
                            </p>
                            {(policeDetails.inspections || []).length === 0 ? (
                              <p className="text-slate-500">No inspections recorded.</p>
                            ) : (
                              <ul className="space-y-1.5">
                                {policeDetails.inspections.slice(0, 4).map((ins) => (
                                  <li key={ins.id} className="flex items-center justify-between gap-2 border-b border-slate-100 pb-1">
                                    <span>{formatDate(ins.inspected_at || ins.created_at)}</span>
                                    <StatusBadge status={ins.result} dot={false} />
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>

                          {/* Violations */}
                          <div className="rounded-xl bg-white p-3.5 border border-navy-100">
                            <p className="flex items-center gap-1.5 font-bold text-navy-900 mb-2">
                              <AlertOctagon className="h-4 w-4 text-red-600" />
                              Violations ({policeDetails.violations?.length || 0})
                            </p>
                            {(policeDetails.violations || []).length === 0 ? (
                              <p className="text-slate-500">No violations on record.</p>
                            ) : (
                              <ul className="space-y-1.5">
                                {policeDetails.violations.slice(0, 4).map((v) => (
                                  <li key={v.id} className="border-b border-slate-100 pb-1">
                                    <p className="font-semibold text-slate-800">{humanizeLabel(v.violation_type)}</p>
                                    <p className="text-[11px] text-slate-500">
                                      Fine {formatINR(v.fine_amount)} • {humanizeLabel(v.status)}
                                    </p>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>

                          {/* Grievances */}
                          <div className="rounded-xl bg-white p-3.5 border border-navy-100">
                            <p className="flex items-center gap-1.5 font-bold text-navy-900 mb-2">
                              <MessageSquareWarning className="h-4 w-4 text-amber-600" />
                              Complaints ({(policeDetails.recent_complaints || policeDetails.grievances || []).length})
                            </p>
                            {(policeDetails.recent_complaints || policeDetails.grievances || []).length === 0 ? (
                              <p className="text-slate-500">No citizen complaints.</p>
                            ) : (
                              <ul className="space-y-1.5">
                                {(policeDetails.recent_complaints || policeDetails.grievances || []).slice(0, 4).map((g) => (
                                  <li key={g.id} className="border-b border-slate-100 pb-1">
                                    <p className="font-semibold text-slate-800">{humanizeLabel(g.category)}</p>
                                    <p className="text-[11px] text-slate-500">{g.complaint_ref} • {humanizeLabel(g.status)}</p>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </div>

                        {/* Documents */}
                        {(policeDetails.documents || []).length > 0 && (
                          <div className="rounded-xl bg-white p-3.5 border border-navy-100">
                            <p className="flex items-center gap-1.5 font-bold text-navy-900 mb-2">
                              <FileText className="h-4 w-4 text-navy-700" />
                              Uploaded Documents ({policeDetails.documents.length})
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {policeDetails.documents.map((doc) => (
                                <span
                                  key={doc.id}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-medium text-slate-700"
                                >
                                  {humanizeLabel(doc.doc_type)}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-600">No additional details returned.</p>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="p-6 text-center space-y-4">
                <p className="text-sm text-slate-700 max-w-lg mx-auto">
                  Do <strong>not</strong> board if the driver refuses verification or displays a counterfeit sticker. Report immediately to Shivamogga Traffic Police.
                </p>
                <div className="flex flex-wrap justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => setMismatchOpen(true)}
                    className="btn-danger"
                  >
                    <Flag className="h-4 w-4" />
                    Report Unauthorised Auto
                  </button>
                  <button
                    type="button"
                    onClick={() => setScannerOpen(true)}
                    className="btn-secondary"
                  >
                    Scan Another QR
                  </button>
                </div>
              </div>
            )}
          </Tilt3DCard>
        )}

        {!loading && !result && (
          <div className="civic-card p-8 text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-navy-50 text-navy-900">
              <QrCode className="h-8 w-8" />
            </div>
            <h2 className="mt-4 text-lg font-bold text-slate-900">Ready to Verify</h2>
            <p className="mt-1 text-sm text-slate-500 max-w-md mx-auto">
              Use the <strong>Scan QR Code</strong> button above (supports phone camera, screenshot upload, or manual entry) or click one of the quick demo verification pills.
            </p>
          </div>
        )}
      </div>

      {/* Scanner Modal */}
      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScan={handleQrScanned}
      />

      {/* Report Mismatch Modal */}
      <Modal
        open={mismatchOpen}
        onClose={() => setMismatchOpen(false)}
        title="Report Driver / QR Mismatch"
        subtitle="Creates a priority 'permit_mismatch' complaint for Shivamogga Traffic Police."
        footer={
          <>
            <button type="button" onClick={() => setMismatchOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button
              type="submit"
              form="mismatch-form"
              disabled={submittingMismatch}
              className="btn-danger"
            >
              {submittingMismatch ? 'Submitting…' : 'Submit Safety Report'}
            </button>
          </>
        }
      >
        <form id="mismatch-form" onSubmit={handleReportMismatch} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label-text">Your Name (optional)</label>
              <input
                value={mismatchForm.reporter_name}
                onChange={(e) => setMismatchForm((p) => ({ ...p, reporter_name: e.target.value }))}
                placeholder="Anonymous allowed"
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Contact Phone (optional)</label>
              <input
                value={mismatchForm.reporter_phone}
                onChange={(e) => setMismatchForm((p) => ({ ...p, reporter_phone: e.target.value }))}
                placeholder="For follow-up"
                className="input-field"
              />
            </div>
          </div>

          <div>
            <label className="label-text">Mismatch Type</label>
            <select
              value={mismatchForm.evidence_type}
              onChange={(e) => setMismatchForm((p) => ({ ...p, evidence_type: e.target.value }))}
              className="input-field"
            >
              <option value="wrong_driver_photo">Driver does not match photo</option>
              <option value="wrong_plate_number">Vehicle number plate mismatch</option>
              <option value="tampered_qr_sticker">Tampered / duplicate QR sticker</option>
              <option value="unauthorised_auto">Unauthorised / expired auto operating</option>
            </select>
          </div>

          <div>
            <label className="label-text">Description *</label>
            <textarea
              rows={3}
              required
              value={mismatchForm.description}
              onChange={(e) => setMismatchForm((p) => ({ ...p, description: e.target.value }))}
              placeholder="Briefly describe the mismatch and location (e.g. near City Bus Stand gate)…"
              className="input-field"
            />
          </div>
        </form>
      </Modal>
    </Layout>
  );
}
