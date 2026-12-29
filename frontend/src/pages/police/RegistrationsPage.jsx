import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Search,
  UserCheck,
  QrCode,
  FileText,
  Download,
  ExternalLink,
  RefreshCw,
  AlertTriangle,
  ShieldCheck,
  Calendar,
  Car,
  Phone,
  Mail,
  MapPin,
} from 'lucide-react';
import api, { buildQuery } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { formatDate, daysUntil, humanizeLabel } from '../../lib/format';
import StatusBadge from '../../components/StatusBadge';
import Modal from '../../components/Modal';
import LoadingSpinner from '../../components/LoadingSpinner';
import EmptyState from '../../components/EmptyState';
import Layout from '../../components/Layout';

const STATUS_TABS = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending' },
  { id: 'active', label: 'Active' },
  { id: 'suspended', label: 'Suspended' },
  { id: 'expired', label: 'Expired' },
  { id: 'rejected', label: 'Rejected' },
];

export default function RegistrationsPage() {
  const toast = useToast();
  const [drivers, setDrivers] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [selectedId, setSelectedId] = useState(null);
  const [dossier, setDossier] = useState(null);
  const [dossierLoading, setDossierLoading] = useState(false);

  const [actionNotes, setActionNotes] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const [renewOpen, setRenewOpen] = useState(false);
  const [renewForm, setRenewForm] = useState({
    license_expiry: '',
    permit_expiry: '',
    insurance_expiry: '',
    fc_expiry: '',
    notes: '',
  });

  const loadDrivers = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQuery({ status: statusFilter, search: search.trim() });
      const res = await api.get(`/api/police/drivers${qs}`);
      const list = Array.isArray(res) ? res : res?.drivers || res?.items || [];
      setDrivers(list);
    } catch (err) {
      toast.error(err.message || 'Failed to load driver registrations');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, toast]);

  useEffect(() => {
    const t = setTimeout(loadDrivers, 200);
    return () => clearTimeout(t);
  }, [loadDrivers]);

  const openDossier = async (driverId) => {
    setSelectedId(driverId);
    setDossier(null);
    setActionNotes('');
    setDossierLoading(true);
    try {
      const res = await api.get(`/api/police/drivers/${driverId}`);
      setDossier(res);
      const drv = res.driver || res;
      const veh = res.vehicle || drv.vehicle || {};
      const nextYear = new Date();
      nextYear.setFullYear(nextYear.getFullYear() + 1);
      const nextYearStr = nextYear.toISOString().slice(0, 10);
      setRenewForm({
        license_expiry: drv.license_expiry || nextYearStr,
        permit_expiry: veh.permit_expiry || nextYearStr,
        insurance_expiry: veh.insurance_expiry || nextYearStr,
        fc_expiry: veh.fc_expiry || nextYearStr,
        notes: '',
      });
    } catch (err) {
      toast.error(err.message || 'Could not load driver dossier');
      setSelectedId(null);
    } finally {
      setDossierLoading(false);
    }
  };

  const handleStatusChange = async (newStatus) => {
    if (!selectedId) return;
    setActionBusy(true);
    try {
      await api.post(`/api/police/drivers/${selectedId}/status`, {
        status: newStatus,
        notes: actionNotes.trim() || `Status updated to ${newStatus} by Traffic Police officer.`,
      });
      toast.success(`Driver registration marked as ${humanizeLabel(newStatus)}.`);
      await loadDrivers();
      await openDossier(selectedId);
    } catch (err) {
      toast.error(err.message || 'Failed to update registration status');
    } finally {
      setActionBusy(false);
    }
  };

  const handleRenewSubmit = async (e) => {
    e.preventDefault();
    if (!selectedId) return;
    setActionBusy(true);
    try {
      await api.post(`/api/police/drivers/${selectedId}/renew`, renewForm);
      toast.success('Licence and vehicle validity renewed.');
      setRenewOpen(false);
      await loadDrivers();
      await openDossier(selectedId);
    } catch (err) {
      toast.error(err.message || 'Renewal failed');
    } finally {
      setActionBusy(false);
    }
  };

  const handleDownloadDoc = async (doc) => {
    try {
      await api.download(`/api/documents/${doc.id}/file`, doc.original_filename || `doc-${doc.id}`);
    } catch (err) {
      toast.error(err.message || 'Unable to download document');
    }
  };

  const drv = dossier?.driver || dossier;
  const veh = dossier?.vehicle || drv?.vehicle;
  const docs = dossier?.documents || [];
  const grievances = dossier?.grievances || dossier?.complaints || [];
  const violations = dossier?.violations || [];
  const inspections = dossier?.inspections || [];
  const permits = dossier?.permits || [];

  return (
    <Layout title="Driver & Vehicle Registrations">
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Driver &amp; Vehicle Registrations
          </h1>
          <p className="text-sm text-slate-500">
            Inspect documents, verify licences, approve pending applications, suspend offenders, or renew validity.
          </p>
        </div>
        <button type="button" onClick={loadDrivers} className="btn-secondary self-start">
          <RefreshCw className="h-4 w-4" />
          Refresh
        </button>
      </div>

      {/* Filter Bar */}
      <div className="civic-card p-4 space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                statusFilter === tab.id
                  ? 'bg-navy-900 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by driver name, driver code, phone, licence no., or auto reg. number…"
            className="input-field pl-10"
          />
        </div>
      </div>

      {/* Registrations Table */}
      <div className="civic-card overflow-hidden">
        {loading ? (
          <LoadingSpinner label="Loading registrations…" />
        ) : drivers.length === 0 ? (
          <EmptyState
            icon={UserCheck}
            title="No registrations found"
            description="Try changing your status filter or search query."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Driver</th>
                  <th className="px-4 py-3">Vehicle &amp; Stand</th>
                  <th className="px-4 py-3">Licence / Permit Expiry</th>
                  <th className="px-4 py-3 text-center">Trips / Complaints</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {drivers.map((d) => {
                  const pDays = daysUntil(d.permit_expiry || d.vehicle?.permit_expiry);
                  const complaints = Number(d.complaint_count ?? d.grievance_count ?? 0);
                  return (
                    <tr
                      key={d.id}
                      onClick={() => openDossier(d.id)}
                      className="cursor-pointer hover:bg-slate-50/90 transition"
                    >
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <img
                            src={`/api/public/driver-photo/${d.driver_code}`}
                            alt={d.full_name || d.name}
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                            className="h-10 w-10 rounded-xl object-cover border border-slate-200 bg-slate-100 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate">{d.full_name || d.name}</div>
                            <div className="text-xs text-slate-500 font-mono">{d.driver_code}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-mono text-xs font-bold text-navy-900">
                          {d.vehicle_reg_number || d.vehicle?.vehicle_reg_number || 'Unassigned'}
                        </div>
                        <div className="text-xs text-slate-500">{d.home_stand_name || d.stand_name || '—'}</div>
                      </td>
                      <td className="px-4 py-3.5 text-xs">
                        <div className="text-slate-700">
                          DL: <span className="font-medium">{formatDate(d.license_expiry)}</span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-slate-600">
                            Permit: {formatDate(d.permit_expiry || d.vehicle?.permit_expiry)}
                          </span>
                          {pDays !== null && pDays <= 30 && (
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                                pDays < 0 ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {pDays < 0 ? 'Expired' : `${pDays}d`}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-center text-xs">
                        <div className="font-semibold text-slate-800">{d.trip_count ?? d.total_trips ?? 0} trips</div>
                        {complaints > 0 ? (
                          <span
                            className={`mt-0.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              complaints >= 2 ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {complaints >= 2 && <AlertTriangle className="h-2.5 w-2.5" />}
                            {complaints} complaint{complaints > 1 ? 's' : ''}
                          </span>
                        ) : (
                          <span className="text-slate-400">Clean</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={d.registration_status || d.status} />
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openDossier(d.id);
                          }}
                          className="rounded-lg border border-navy-200 bg-navy-50 px-3 py-1.5 text-xs font-semibold text-navy-900 hover:bg-navy-100"
                        >
                          Open Dossier
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Driver Dossier Modal */}
      <Modal
        open={Boolean(selectedId)}
        onClose={() => setSelectedId(null)}
        title={drv ? `${drv.full_name || drv.name} — Driver Dossier` : 'Driver Dossier'}
        subtitle={drv ? `${drv.driver_code} • ${veh?.vehicle_reg_number || 'No Vehicle'}` : ''}
        size="xl"
      >
        {dossierLoading || !drv ? (
          <LoadingSpinner label="Loading full verification dossier…" />
        ) : (
          <div className="space-y-5">
            {/* Profile Summary */}
            <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-4">
                <img
                  src={`/api/public/driver-photo/${drv.driver_code}`}
                  alt={drv.full_name}
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                  className="h-20 w-20 rounded-2xl object-cover border-2 border-white shadow-sm bg-slate-200"
                />
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-lg font-extrabold text-slate-900">{drv.full_name}</h3>
                    <StatusBadge status={drv.registration_status} />
                    {grievances.length >= 2 && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-bold text-red-700">
                        <AlertTriangle className="h-3 w-3" /> Repeat Complaints ({grievances.length})
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1"><Phone className="h-3.5 w-3.5" /> {drv.phone || '—'}</span>
                    <span className="inline-flex items-center gap-1"><Mail className="h-3.5 w-3.5" /> {drv.email || '—'}</span>
                    <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" /> {drv.home_stand_name || '—'}</span>
                  </div>
                  <p className="text-xs text-slate-500">Address: {drv.address || '—'} • Emergency: {drv.emergency_contact || '—'}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {drv.qr_token && (
                  <Link
                    to={`/verify/${drv.qr_token}`}
                    target="_blank"
                    className="btn-secondary text-xs py-2 px-3"
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    QR Preview
                    <ExternalLink className="h-3 w-3" />
                  </Link>
                )}
              </div>
            </div>

            {/* Details Grid */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-navy-800" /> Driving Licence
                </h4>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-slate-500 block">Licence No.</span>
                    <span className="font-mono font-bold text-slate-900">{drv.license_number || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Expiry Date</span>
                    <span className="font-semibold text-slate-900">{formatDate(drv.license_expiry)}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Rating</span>
                    <span className="font-semibold text-amber-700">★ {Number(drv.rating_avg || 0).toFixed(1)}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Active Since</span>
                    <span className="font-semibold text-slate-900">{formatDate(drv.active_since)}</span>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 p-4 space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <Car className="h-4 w-4 text-auto-600" /> Vehicle &amp; Permit
                </h4>
                {veh ? (
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <span className="text-slate-500 block">Reg Number</span>
                      <span className="font-mono font-bold text-navy-900">{veh.vehicle_reg_number}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Fuel / Type</span>
                      <span className="font-semibold text-slate-900">{veh.fuel_type} • {veh.vehicle_type}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Permit Expiry</span>
                      <span className="font-semibold text-slate-900">{formatDate(veh.permit_expiry)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Insurance / FC</span>
                      <span className="font-semibold text-slate-900">
                        {formatDate(veh.insurance_expiry)} / {formatDate(veh.fc_expiry)}
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">No vehicle linked yet.</p>
                )}
              </div>
            </div>

            {/* Documents */}
            <div className="rounded-xl border border-slate-200 p-4">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3 flex items-center gap-1.5">
                <FileText className="h-4 w-4 text-navy-800" /> Uploaded Documents ({docs.length})
              </h4>
              {docs.length === 0 ? (
                <p className="text-xs text-slate-500">No uploaded documents on file.</p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {docs.map((doc) => (
                    <div key={doc.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 truncate">{humanizeLabel(doc.doc_type)}</div>
                        <div className="text-[11px] text-slate-500 truncate">{doc.original_filename}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDownloadDoc(doc)}
                        className="inline-flex items-center gap-1 rounded-lg bg-white border border-slate-300 px-2.5 py-1 font-semibold text-navy-900 hover:bg-slate-100 shrink-0"
                      >
                        <Download className="h-3 w-3" /> View
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* History Summary: Complaints, Violations, Inspections */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="rounded-xl border border-slate-200 p-3.5">
                <div className="text-xs font-bold text-slate-700 mb-2">Complaints ({grievances.length})</div>
                {grievances.length === 0 ? (
                  <p className="text-xs text-slate-400">No complaints</p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {grievances.slice(0, 4).map((g) => (
                      <li key={g.id} className="rounded bg-slate-50 p-2">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono font-semibold text-slate-800">{g.complaint_ref}</span>
                          <StatusBadge status={g.status} dot={false} />
                        </div>
                        <div className="text-slate-500 mt-0.5 truncate">{humanizeLabel(g.category)}: {g.description}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 p-3.5">
                <div className="text-xs font-bold text-slate-700 mb-2">Violations ({violations.length})</div>
                {violations.length === 0 ? (
                  <p className="text-xs text-slate-400">No violations</p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {violations.slice(0, 4).map((v) => (
                      <li key={v.id} className="rounded bg-red-50/50 p-2">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-semibold text-red-900">{humanizeLabel(v.violation_type)}</span>
                          <StatusBadge status={v.status} dot={false} />
                        </div>
                        <div className="text-slate-500 mt-0.5">₹{v.fine_amount} • {formatDate(v.occurred_at)}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 p-3.5">
                <div className="text-xs font-bold text-slate-700 mb-2">Inspections ({inspections.length})</div>
                {inspections.length === 0 ? (
                  <p className="text-xs text-slate-400">No inspections yet</p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {inspections.slice(0, 4).map((ins) => (
                      <li key={ins.id} className="rounded bg-slate-50 p-2">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono font-semibold text-slate-800">{ins.inspection_ref}</span>
                          <StatusBadge status={ins.result} dot={false} />
                        </div>
                        <div className="text-slate-500 mt-0.5">{formatDate(ins.inspected_at)}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {permits.length > 0 && (
              <div className="text-xs text-slate-500">
                Active Permit Record: <span className="font-mono font-semibold text-slate-800">{permits[0].permit_number}</span> (valid until {formatDate(permits[0].valid_until)})
              </div>
            )}

            {/* Officer Actions */}
            <div className="rounded-2xl border-2 border-navy-100 bg-navy-50/40 p-4 space-y-3">
              <label className="label-text">Officer Remarks (recorded in immutable audit trail)</label>
              <textarea
                rows={2}
                value={actionNotes}
                onChange={(e) => setActionNotes(e.target.value)}
                placeholder="Enter verification outcome, reason for suspension/rejection, or renewal remarks…"
                className="input-field"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => handleStatusChange('active')}
                  className="btn-emerald text-xs py-2"
                >
                  Approve / Activate
                </button>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => handleStatusChange('suspended')}
                  className="btn-danger text-xs py-2"
                >
                  Suspend
                </button>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => handleStatusChange('rejected')}
                  className="btn-secondary text-xs py-2 text-red-700 border-red-200 hover:bg-red-50"
                >
                  Reject
                </button>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => setRenewOpen(true)}
                  className="btn-amber text-xs py-2 ml-auto"
                >
                  <Calendar className="h-3.5 w-3.5" />
                  Renew Dates
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Renew Dates Modal */}
      <Modal
        open={renewOpen}
        onClose={() => setRenewOpen(false)}
        title="Renew Licence & Vehicle Validity"
        subtitle={drv ? `${drv.full_name} (${veh?.vehicle_reg_number || drv.driver_code})` : ''}
        size="md"
      >
        <form onSubmit={handleRenewSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label-text">Driving Licence Expiry</label>
              <input
                type="date"
                value={renewForm.license_expiry}
                onChange={(e) => setRenewForm({ ...renewForm, license_expiry: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Permit Expiry</label>
              <input
                type="date"
                value={renewForm.permit_expiry}
                onChange={(e) => setRenewForm({ ...renewForm, permit_expiry: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Insurance Expiry</label>
              <input
                type="date"
                value={renewForm.insurance_expiry}
                onChange={(e) => setRenewForm({ ...renewForm, insurance_expiry: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Fitness Certificate (FC)</label>
              <input
                type="date"
                value={renewForm.fc_expiry}
                onChange={(e) => setRenewForm({ ...renewForm, fc_expiry: e.target.value })}
                className="input-field"
              />
            </div>
          </div>
          <div>
            <label className="label-text">Renewal Remarks</label>
            <textarea
              rows={2}
              value={renewForm.notes}
              onChange={(e) => setRenewForm({ ...renewForm, notes: e.target.value })}
              placeholder="Receipt number or verification remarks…"
              className="input-field"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setRenewOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={actionBusy} className="btn-emerald">
              Save Renewal
            </button>
          </div>
        </form>
      </Modal>
    </div>
    </Layout>
  );
}
