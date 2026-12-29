import React, { useCallback, useEffect, useState } from 'react';
import {
  FileCheck2,
  Plus,
  Car,
  RefreshCw,
  Search,
  Calendar,
  QrCode,
  Edit3,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import api, { buildQuery } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { formatDate, daysUntil } from '../../lib/format';
import StatusBadge from '../../components/StatusBadge';
import Modal from '../../components/Modal';
import LoadingSpinner from '../../components/LoadingSpinner';
import EmptyState from '../../components/EmptyState';
import Layout from '../../components/Layout';

const PERMIT_FILTERS = [
  { id: 'all', label: 'All Permits' },
  { id: 'active', label: 'Active' },
  { id: 'expiring_soon', label: 'Expiring Soon (30d)' },
  { id: 'expired', label: 'Expired' },
  { id: 'suspended', label: 'Suspended' },
];

export default function PermitsPage() {
  const toast = useToast();
  const [permits, setPermits] = useState([]);
  const [vehicles, setVehicles] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [permitModalOpen, setPermitModalOpen] = useState(false);
  const [editingPermit, setEditingPermit] = useState(null);
  const [permitForm, setPermitForm] = useState({
    vehicle_id: '',
    permit_number: '',
    permit_type: 'Contract Carriage - Auto',
    valid_from: new Date().toISOString().slice(0, 10),
    valid_until: '',
    status: 'active',
    remarks: '',
  });

  const [vehicleModalOpen, setVehicleModalOpen] = useState(false);
  const [vehicleForm, setVehicleForm] = useState({
    driver_id: '',
    vehicle_reg_number: '',
    vehicle_type: 'Auto Rickshaw',
    chassis_no: '',
    fuel_type: 'LPG',
    seating_capacity: 3,
    permit_number: '',
    permit_expiry: '',
    insurance_expiry: '',
    fc_expiry: '',
    status: 'active',
  });
  const [busy, setBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQuery({ status: statusFilter });
      const [pRes, vRes, dRes] = await Promise.all([
        api.get(`/api/police/permits${qs}`),
        api.get('/api/police/vehicles'),
        api.get('/api/police/drivers').catch(() => []),
      ]);
      setPermits(Array.isArray(pRes) ? pRes : pRes?.permits || []);
      setVehicles(Array.isArray(vRes) ? vRes : vRes?.vehicles || []);
      setDrivers(Array.isArray(dRes) ? dRes : dRes?.drivers || []);
    } catch (err) {
      toast.error(err.message || 'Failed to load permit & vehicle registry');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openIssuePermit = (prefillVehicleId = '') => {
    setEditingPermit(null);
    const nextYear = new Date();
    nextYear.setFullYear(nextYear.getFullYear() + 1);
    setPermitForm({
      vehicle_id: prefillVehicleId ? String(prefillVehicleId) : '',
      permit_number: `KA14-PRM-${Math.floor(1000 + Math.random() * 9000)}`,
      permit_type: 'Contract Carriage - Auto',
      valid_from: new Date().toISOString().slice(0, 10),
      valid_until: nextYear.toISOString().slice(0, 10),
      status: 'active',
      remarks: '',
    });
    setPermitModalOpen(true);
  };

  const openEditPermit = (permit) => {
    setEditingPermit(permit);
    setPermitForm({
      vehicle_id: String(permit.vehicle_id || ''),
      permit_number: permit.permit_number || '',
      permit_type: permit.permit_type || 'Contract Carriage - Auto',
      valid_from: permit.valid_from || new Date().toISOString().slice(0, 10),
      valid_until: permit.valid_until || '',
      status: permit.status || 'active',
      remarks: permit.remarks || '',
    });
    setPermitModalOpen(true);
  };

  const handleSavePermit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (editingPermit) {
        await api.patch(`/api/police/permits/${editingPermit.id}`, {
          valid_from: permitForm.valid_from,
          valid_until: permitForm.valid_until,
          status: permitForm.status,
          remarks: permitForm.remarks,
          permit_type: permitForm.permit_type,
        });
        toast.success('Permit updated successfully.');
      } else {
        await api.post('/api/police/permits', {
          ...permitForm,
          vehicle_id: Number(permitForm.vehicle_id),
        });
        toast.success('Permit issued / renewed successfully.');
      }
      setPermitModalOpen(false);
      await loadData();
    } catch (err) {
      toast.error(err.message || 'Could not save permit');
    } finally {
      setBusy(false);
    }
  };

  const openAddVehicle = () => {
    const nextYear = new Date();
    nextYear.setFullYear(nextYear.getFullYear() + 1);
    const yStr = nextYear.toISOString().slice(0, 10);
    setVehicleForm({
      driver_id: '',
      vehicle_reg_number: 'KA-14-',
      vehicle_type: 'Auto Rickshaw',
      chassis_no: '',
      fuel_type: 'LPG',
      seating_capacity: 3,
      permit_number: `KA14-PRM-${Math.floor(1000 + Math.random() * 9000)}`,
      permit_expiry: yStr,
      insurance_expiry: yStr,
      fc_expiry: yStr,
      status: 'active',
    });
    setVehicleModalOpen(true);
  };

  const handleAddVehicle = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post('/api/police/vehicles', {
        ...vehicleForm,
        driver_id: vehicleForm.driver_id ? Number(vehicleForm.driver_id) : null,
        seating_capacity: Number(vehicleForm.seating_capacity || 3),
      });
      toast.success(`Vehicle ${vehicleForm.vehicle_reg_number} registered.`);
      setVehicleModalOpen(false);
      await loadData();
    } catch (err) {
      toast.error(err.message || 'Failed to register vehicle');
    } finally {
      setBusy(false);
    }
  };

  const filteredPermits = permits.filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return [p.permit_number, p.vehicle_reg_number, p.driver_name, p.permit_type]
      .filter(Boolean)
      .some((val) => String(val).toLowerCase().includes(q));
  });

  const renderCountdown = (dateStr) => {
    const d = daysUntil(dateStr);
    if (d === null) return <span className="text-slate-400">—</span>;
    if (d < 0) {
      return (
        <span className="inline-flex rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-700">
          {Math.abs(d)}d overdue
        </span>
      );
    }
    if (d <= 30) {
      return (
        <span className="inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800">
          {d}d left
        </span>
      );
    }
    return (
      <span className="inline-flex rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
        {d}d left
      </span>
    );
  };

  return (
    <Layout title="Vehicle & Permit Registry">
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Vehicle &amp; Permit Registry
          </h1>
          <p className="text-sm text-slate-500">
            Track contract carriage permits, fitness validity, insurance, and register new Shivamogga auto-rickshaws.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={loadData} className="btn-secondary">
            <RefreshCw className="h-4 w-4" />
          </button>
          <button type="button" onClick={openAddVehicle} className="btn-secondary">
            <Car className="h-4 w-4" />
            Add Vehicle
          </button>
          <button type="button" onClick={() => openIssuePermit()} className="btn-primary">
            <Plus className="h-4 w-4" />
            Issue / Renew Permit
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="civic-card p-4 space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {PERMIT_FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                statusFilter === f.id
                  ? 'bg-navy-900 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by permit number, vehicle registration, or driver name…"
            className="input-field pl-10"
          />
        </div>
      </div>

      {/* Permits Table */}
      <div className="civic-card overflow-hidden">
        {loading ? (
          <LoadingSpinner label="Loading permit registry…" />
        ) : filteredPermits.length === 0 ? (
          <EmptyState
            icon={FileCheck2}
            title="No permits match this filter"
            description="Adjust your status filter or issue a new permit."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Permit Number</th>
                  <th className="px-4 py-3">Vehicle &amp; Driver</th>
                  <th className="px-4 py-3">Validity Period</th>
                  <th className="px-4 py-3">Countdown</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPermits.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/80">
                    <td className="px-5 py-3.5">
                      <div className="font-mono text-xs font-bold text-navy-900">{p.permit_number}</div>
                      <div className="text-[11px] text-slate-500">{p.permit_type || 'Contract Carriage'}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-mono text-xs font-semibold text-slate-900">
                        {p.vehicle_reg_number || `Vehicle #${p.vehicle_id}`}
                      </div>
                      <div className="text-xs text-slate-500">{p.driver_name || 'Unassigned'}</div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-700">
                      <div>From: {formatDate(p.valid_from)}</div>
                      <div className="font-semibold">Until: {formatDate(p.valid_until)}</div>
                    </td>
                    <td className="px-4 py-3.5">{renderCountdown(p.valid_until)}</td>
                    <td className="px-4 py-3.5">
                      <StatusBadge status={p.computed_status || p.status} />
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center gap-2">
                        {p.qr_token && (
                          <Link
                            to={`/verify/${p.qr_token}`}
                            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                            title="Verify Vehicle QR"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                          </Link>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditPermit(p)}
                          className="inline-flex items-center gap-1 rounded-lg border border-navy-200 bg-navy-50 px-2.5 py-1.5 text-xs font-semibold text-navy-900 hover:bg-navy-100"
                        >
                          <Edit3 className="h-3 w-3" /> Update / Renew
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Vehicle Inventory Strip */}
      {vehicles.length > 0 && (
        <div className="civic-card p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-bold text-slate-900">Registered Auto-Rickshaws ({vehicles.length})</h2>
            <span className="text-xs text-slate-500">KA-14 Shivamogga Fleet</span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {vehicles.map((v) => (
              <div key={v.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 flex flex-col justify-between gap-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono text-sm font-bold text-navy-900">{v.vehicle_reg_number}</div>
                    <div className="text-xs text-slate-500">{v.fuel_type} • {v.vehicle_type} • {v.driver_name || 'No driver'}</div>
                  </div>
                  <StatusBadge status={v.status} dot={false} />
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-600 border-t border-slate-200/70 pt-2">
                  <span>Permit: {formatDate(v.permit_expiry)}</span>
                  <button
                    type="button"
                    onClick={() => openIssuePermit(v.id)}
                    className="font-semibold text-navy-800 hover:underline inline-flex items-center gap-1"
                  >
                    <Calendar className="h-3 w-3" /> Permit
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Issue / Edit Permit Modal */}
      <Modal
        open={permitModalOpen}
        onClose={() => setPermitModalOpen(false)}
        title={editingPermit ? `Update Permit ${editingPermit.permit_number}` : 'Issue / Renew Permit'}
        size="md"
      >
        <form onSubmit={handleSavePermit} className="space-y-4">
          {!editingPermit && (
            <div>
              <label className="label-text">Select Vehicle</label>
              <select
                required
                value={permitForm.vehicle_id}
                onChange={(e) => setPermitForm({ ...permitForm, vehicle_id: e.target.value })}
                className="input-field"
              >
                <option value="">Choose vehicle…</option>
                {vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.vehicle_reg_number} {v.driver_name ? `— ${v.driver_name}` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label-text">Permit Number</label>
              <input
                required
                disabled={Boolean(editingPermit)}
                value={permitForm.permit_number}
                onChange={(e) => setPermitForm({ ...permitForm, permit_number: e.target.value })}
                className="input-field font-mono"
              />
            </div>
            <div>
              <label className="label-text">Permit Status</label>
              <select
                value={permitForm.status}
                onChange={(e) => setPermitForm({ ...permitForm, status: e.target.value })}
                className="input-field"
              >
                <option value="active">Active</option>
                <option value="expiring_soon">Expiring Soon</option>
                <option value="expired">Expired</option>
                <option value="suspended">Suspended</option>
              </select>
            </div>
            <div>
              <label className="label-text">Valid From</label>
              <input
                required
                type="date"
                value={permitForm.valid_from}
                onChange={(e) => setPermitForm({ ...permitForm, valid_from: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Valid Until</label>
              <input
                required
                type="date"
                value={permitForm.valid_until}
                onChange={(e) => setPermitForm({ ...permitForm, valid_until: e.target.value })}
                className="input-field"
              />
            </div>
          </div>
          <div>
            <label className="label-text">Permit Type</label>
            <input
              value={permitForm.permit_type}
              onChange={(e) => setPermitForm({ ...permitForm, permit_type: e.target.value })}
              className="input-field"
            />
          </div>
          <div>
            <label className="label-text">Officer Remarks</label>
            <textarea
              rows={2}
              value={permitForm.remarks}
              onChange={(e) => setPermitForm({ ...permitForm, remarks: e.target.value })}
              className="input-field"
              placeholder="Permit issue/renewal note…"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPermitModalOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="btn-primary">
              {editingPermit ? 'Update Permit' : 'Issue Permit'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Add Vehicle Modal */}
      <Modal
        open={vehicleModalOpen}
        onClose={() => setVehicleModalOpen(false)}
        title="Register New Auto-Rickshaw"
        subtitle="Creates a vehicle record and unique opaque QR verification token"
        size="lg"
      >
        <form onSubmit={handleAddVehicle} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label-text">Registration Number *</label>
              <input
                required
                value={vehicleForm.vehicle_reg_number}
                onChange={(e) => setVehicleForm({ ...vehicleForm, vehicle_reg_number: e.target.value.toUpperCase() })}
                placeholder="KA-14-F-1234"
                className="input-field font-mono"
              />
            </div>
            <div>
              <label className="label-text">Assign Driver (optional)</label>
              <select
                value={vehicleForm.driver_id}
                onChange={(e) => setVehicleForm({ ...vehicleForm, driver_id: e.target.value })}
                className="input-field"
              >
                <option value="">Unassigned</option>
                {drivers.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.full_name} ({d.driver_code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label-text">Vehicle Type</label>
              <select
                value={vehicleForm.vehicle_type}
                onChange={(e) => setVehicleForm({ ...vehicleForm, vehicle_type: e.target.value })}
                className="input-field"
              >
                <option value="Auto Rickshaw">Auto Rickshaw</option>
                <option value="E-Auto Rickshaw">E-Auto Rickshaw</option>
              </select>
            </div>
            <div>
              <label className="label-text">Fuel Type</label>
              <select
                value={vehicleForm.fuel_type}
                onChange={(e) => setVehicleForm({ ...vehicleForm, fuel_type: e.target.value })}
                className="input-field"
              >
                <option value="LPG">LPG</option>
                <option value="CNG">CNG</option>
                <option value="Petrol">Petrol</option>
                <option value="Electric">Electric</option>
              </select>
            </div>
            <div>
              <label className="label-text">Chassis Number</label>
              <input
                value={vehicleForm.chassis_no}
                onChange={(e) => setVehicleForm({ ...vehicleForm, chassis_no: e.target.value })}
                placeholder="MD2A..."
                className="input-field font-mono"
              />
            </div>
            <div>
              <label className="label-text">Permit Number</label>
              <input
                value={vehicleForm.permit_number}
                onChange={(e) => setVehicleForm({ ...vehicleForm, permit_number: e.target.value })}
                className="input-field font-mono"
              />
            </div>
            <div>
              <label className="label-text">Permit Expiry *</label>
              <input
                required
                type="date"
                value={vehicleForm.permit_expiry}
                onChange={(e) => setVehicleForm({ ...vehicleForm, permit_expiry: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Insurance Expiry *</label>
              <input
                required
                type="date"
                value={vehicleForm.insurance_expiry}
                onChange={(e) => setVehicleForm({ ...vehicleForm, insurance_expiry: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">FC Expiry *</label>
              <input
                required
                type="date"
                value={vehicleForm.fc_expiry}
                onChange={(e) => setVehicleForm({ ...vehicleForm, fc_expiry: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Status</label>
              <select
                value={vehicleForm.status}
                onChange={(e) => setVehicleForm({ ...vehicleForm, status: e.target.value })}
                className="input-field"
              >
                <option value="active">Active</option>
                <option value="pending">Pending</option>
                <option value="suspended">Suspended</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setVehicleModalOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="btn-primary">
              Register Vehicle
            </button>
          </div>
        </form>
      </Modal>
    </div>
    </Layout>
  );
}
