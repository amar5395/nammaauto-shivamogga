import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  FileWarning,
  Plus,
  RefreshCw,
  AlertTriangle,
  Search,
  Edit3,
} from 'lucide-react';
import api from '../../lib/api';
import { useToast } from '../../lib/toast';
import { formatINR, formatDateTime, humanizeLabel } from '../../lib/format';
import StatusBadge from '../../components/StatusBadge';
import Modal from '../../components/Modal';
import LoadingSpinner from '../../components/LoadingSpinner';
import EmptyState from '../../components/EmptyState';
import Layout from '../../components/Layout';

const VIOLATION_TYPES = [
  { value: 'Over-Distance Operation (>10 km)', label: 'Over-Distance Operation (>10 km) — Auto Limit Fine' },
  { value: 'overcharging', label: 'Overcharging Passenger' },
  { value: 'unauthorised_operation', label: 'Unauthorised Operation / Fake QR' },
  { value: 'permit_breach', label: 'Permit / Expiry Breach' },
  { value: 'refusal_of_service', label: 'Refusal of Service' },
  { value: 'unsafe_driving', label: 'Unsafe / Rash Driving' },
  { value: 'no_uniform_or_badge', label: 'No Uniform / Badge / Meter Tampering' },
  { value: 'other', label: 'Other Violation' },
];

const STATUS_OPTIONS = ['open', 'paid', 'contested', 'resolved', 'dismissed'];

function isOverDistanceViolation(v) {
  const hay = `${v?.violation_type || ''} ${v?.enforcement_action || ''} ${v?.description || ''}`;
  return /over[- ]?distance|>\s*10\s*km|10\s*km\s*limit/i.test(hay);
}

export default function ViolationsPage() {
  const toast = useToast();
  const [violations, setViolations] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [policy, setPolicy] = useState({ max_distance_km: 10, over_distance_fine_amount: 500 });

  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    driver_id: '',
    vehicle_id: '',
    violation_type: 'Over-Distance Operation (>10 km)',
    fine_amount: 500,
    location: 'City Bus Stand, Shivamogga',
    description: '',
    enforcement_action: 'Challan Issued',
    officer_remarks: '',
    status: 'open',
  });

  const [editTarget, setEditTarget] = useState(null);
  const [editStatus, setEditStatus] = useState('open');
  const [editRemarks, setEditRemarks] = useState('');
  const [editAction, setEditAction] = useState('');
  const [busy, setBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [vRes, dRes, fRes] = await Promise.all([
        api.get('/api/police/violations'),
        api.get('/api/police/drivers').catch(() => []),
        api.get('/api/fares/current').catch(() => null),
      ]);
      setViolations(Array.isArray(vRes) ? vRes : vRes?.violations || []);
      setDrivers(Array.isArray(dRes) ? dRes : dRes?.drivers || []);
      if (fRes) {
        setPolicy({
          max_distance_km: Number(fRes.max_distance_km ?? 10),
          over_distance_fine_amount: Number(fRes.over_distance_fine_amount ?? 500),
        });
      }
    } catch (err) {
      toast.error(err.message || 'Failed to load violations registry');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Count violations per driver to highlight repeat offenders
  const driverViolationCounts = useMemo(() => {
    const map = {};
    violations.forEach((v) => {
      const key = String(v.driver_id);
      map[key] = (map[key] || 0) + 1;
    });
    return map;
  }, [violations]);

  const handleDriverSelect = (id) => {
    const d = drivers.find((item) => String(item.id) === String(id));
    setCreateForm((prev) => ({
      ...prev,
      driver_id: id,
      vehicle_id: d?.vehicle_id || d?.vehicle?.id ? String(d.vehicle_id || d.vehicle?.id) : '',
    }));
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post('/api/police/violations', {
        ...createForm,
        driver_id: Number(createForm.driver_id),
        vehicle_id: createForm.vehicle_id ? Number(createForm.vehicle_id) : undefined,
        fine_amount: Number(createForm.fine_amount || 0),
      });
      toast.success('Violation recorded and added to enforcement registry.');
      setCreateOpen(false);
      await loadData();
    } catch (err) {
      toast.error(err.message || 'Could not record violation');
    } finally {
      setBusy(false);
    }
  };

  const openEdit = (v) => {
    setEditTarget(v);
    setEditStatus(v.status || 'open');
    setEditRemarks(v.officer_remarks || '');
    setEditAction(v.enforcement_action || 'Challan Issued');
  };

  const handleUpdate = async (e) => {
    e.preventDefault();
    if (!editTarget) return;
    setBusy(true);
    try {
      await api.patch(`/api/police/violations/${editTarget.id}`, {
        status: editStatus,
        officer_remarks: editRemarks,
        enforcement_action: editAction,
      });
      toast.success('Violation status updated.');
      setEditTarget(null);
      await loadData();
    } catch (err) {
      toast.error(err.message || 'Failed to update violation');
    } finally {
      setBusy(false);
    }
  };

  const filtered = violations.filter((v) => {
    if (statusFilter !== 'all' && v.status !== statusFilter) return false;
    if (typeFilter !== 'all' && v.violation_type !== typeFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [v.violation_ref, v.driver_name, v.vehicle_reg_number, v.location, v.description]
      .filter(Boolean)
      .some((x) => String(x).toLowerCase().includes(q));
  });

  const handleViolationTypeChange = (nextType) => {
    const isOver = /over[- ]?distance|10\s*km/i.test(nextType);
    setCreateForm((prev) => ({
      ...prev,
      violation_type: nextType,
      fine_amount: isOver ? policy.over_distance_fine_amount : prev.fine_amount,
      enforcement_action: isOver ? `Auto-flagged (>${policy.max_distance_km} km limit)` : 'Challan Issued',
    }));
  };

  const totalFines = violations.reduce((acc, v) => acc + Number(v.fine_amount || 0), 0);
  const openCount = violations.filter((v) => v.status === 'open' || v.status === 'pending').length;
  const overDistanceCount = violations.filter(isOverDistanceViolation).length;

  return (
    <Layout title="Violations & Enforcement">
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Violation &amp; Enforcement Registry
          </h1>
          <p className="text-sm text-slate-500">
            Log challans, overcharging penalties, permit breaches, and &gt;{policy.max_distance_km} km violations ({openCount} open/pending • {overDistanceCount} over-distance • {formatINR(totalFines)} total fines).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={loadData} className="btn-secondary">
            <RefreshCw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setCreateForm({
                driver_id: '',
                vehicle_id: '',
                violation_type: 'Over-Distance Operation (>10 km)',
                fine_amount: policy.over_distance_fine_amount,
                location: 'City Bus Stand, Shivamogga',
                description: '',
                enforcement_action: `Challan Issued (>${policy.max_distance_km} km limit)`,
                officer_remarks: '',
                status: 'open',
              });
              setCreateOpen(true);
            }}
            className="btn-danger"
          >
            <Plus className="h-4 w-4" />
            Record Violation
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="civic-card p-4 grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ref, driver, vehicle, location…"
            className="input-field pl-10"
          />
        </div>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="input-field">
          <option value="all">All Statuses</option>
          {STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>{humanizeLabel(s)}</option>
          ))}
        </select>
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="input-field">
          <option value="all">All Violation Types</option>
          {VIOLATION_TYPES.map((t) => (
            <option key={t.value} value={t.value}>{t.label}</option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="civic-card overflow-hidden">
        {loading ? (
          <LoadingSpinner label="Loading violations…" />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={FileWarning}
            title="No violations found"
            description="Adjust filters or record a new enforcement action."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Ref &amp; Date</th>
                  <th className="px-4 py-3">Driver &amp; Vehicle</th>
                  <th className="px-4 py-3">Violation &amp; Location</th>
                  <th className="px-4 py-3 text-right">Fine</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((v) => {
                  const repeatCount = driverViolationCounts[String(v.driver_id)] || 0;
                  const isRepeat = repeatCount >= 2;
                  const isOverDist = isOverDistanceViolation(v);
                  const isAutoFlagged = /auto-flagged/i.test(v.enforcement_action || '');
                  return (
                    <tr key={v.id} className={isOverDist || isRepeat ? 'bg-red-50/35 hover:bg-red-50/65' : 'hover:bg-slate-50'}>
                      <td className="px-5 py-3.5">
                        <div className="font-mono text-xs font-bold text-navy-900">{v.violation_ref}</div>
                        <div className="text-[11px] text-slate-500">{formatDateTime(v.occurred_at || v.created_at)}</div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-900">{v.driver_name || `Driver #${v.driver_id}`}</span>
                          {isRepeat && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                              <AlertTriangle className="h-2.5 w-2.5" /> Repeat ({repeatCount})
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-xs text-slate-500">{v.vehicle_reg_number || '—'}</div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-slate-800">{humanizeLabel(v.violation_type)}</span>
                          {isOverDist && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white">
                              &gt;{policy.max_distance_km} km Limit
                            </span>
                          )}
                          {isAutoFlagged && (
                            <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900 border border-amber-200">
                              Auto-Flagged
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500">{v.location || 'Shivamogga'} • {v.enforcement_action}</div>
                      </td>
                      <td className="px-4 py-3.5 text-right font-bold text-red-700 tabular-nums">
                        {formatINR(v.fine_amount)}
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge status={v.status} />
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => openEdit(v)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <Edit3 className="h-3 w-3" /> Update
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

      {/* Record Violation Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Record Violation & Enforcement Action"
        size="lg"
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label-text">Driver *</label>
              <select
                required
                value={createForm.driver_id}
                onChange={(e) => handleDriverSelect(e.target.value)}
                className="input-field"
              >
                <option value="">Select driver…</option>
                {drivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.full_name} ({d.vehicle_reg_number || d.driver_code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label-text">Violation Type *</label>
              <select
                value={createForm.violation_type}
                onChange={(e) => handleViolationTypeChange(e.target.value)}
                className="input-field"
              >
                {VIOLATION_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>{t.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="label-text">Fine Amount (₹)</label>
              <input
                type="number"
                min="0"
                step="50"
                value={createForm.fine_amount}
                onChange={(e) => setCreateForm({ ...createForm, fine_amount: e.target.value })}
                className="input-field"
              />
              {/over[- ]?distance|10\s*km/i.test(createForm.violation_type) && (
                <p className="mt-1 text-[11px] font-semibold text-red-700">
                  Auto-filled from active {policy.max_distance_km} km limit rule ({formatINR(policy.over_distance_fine_amount)}).
                </p>
              )}
            </div>
            <div>
              <label className="label-text">Enforcement Action</label>
              <input
                value={createForm.enforcement_action}
                onChange={(e) => setCreateForm({ ...createForm, enforcement_action: e.target.value })}
                placeholder="Challan Issued / Warning / Permit Suspended"
                className="input-field"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label-text">Incident Location</label>
              <input
                value={createForm.location}
                onChange={(e) => setCreateForm({ ...createForm, location: e.target.value })}
                className="input-field"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label-text">Description</label>
              <textarea
                rows={2}
                value={createForm.description}
                onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })}
                placeholder="Factual description of violation…"
                className="input-field"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label-text">Officer Remarks</label>
              <input
                value={createForm.officer_remarks}
                onChange={(e) => setCreateForm({ ...createForm, officer_remarks: e.target.value })}
                className="input-field"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={busy} className="btn-danger">Record Violation</button>
          </div>
        </form>
      </Modal>

      {/* Update Violation Status Modal */}
      <Modal
        open={Boolean(editTarget)}
        onClose={() => setEditTarget(null)}
        title={editTarget ? `Update ${editTarget.violation_ref}` : 'Update Violation'}
        size="md"
      >
        <form onSubmit={handleUpdate} className="space-y-4">
          <div>
            <label className="label-text">Resolution / Payment Status</label>
            <select value={editStatus} onChange={(e) => setEditStatus(e.target.value)} className="input-field">
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>{humanizeLabel(s)}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="label-text">Enforcement Action</label>
            <input value={editAction} onChange={(e) => setEditAction(e.target.value)} className="input-field" />
          </div>
          <div>
            <label className="label-text">Officer Remarks</label>
            <textarea rows={3} value={editRemarks} onChange={(e) => setEditRemarks(e.target.value)} className="input-field" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setEditTarget(null)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={busy} className="btn-primary">Save Changes</button>
          </div>
        </form>
      </Modal>
    </div>
    </Layout>
  );
}
