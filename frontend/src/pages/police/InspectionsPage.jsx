import React, { useCallback, useEffect, useState } from 'react';
import {
  ClipboardCheck,
  QrCode,
  CheckCircle2,
  XCircle,
  RefreshCw,
  Plus,
  Car,
} from 'lucide-react';
import api from '../../lib/api';
import { useToast } from '../../lib/toast';
import { formatDateTime } from '../../lib/format';
import StatusBadge from '../../components/StatusBadge';
import LoadingSpinner from '../../components/LoadingSpinner';
import EmptyState from '../../components/EmptyState';
import QrScannerModal from '../../components/QrScannerModal';
import Layout from '../../components/Layout';

const CHECKLIST_ITEMS = [
  { key: 'meter_ok', label: 'Fare Meter Calibrated & Working' },
  { key: 'docs_ok', label: 'Licence, RC, Insurance & FC Valid' },
  { key: 'qr_visible', label: 'Official QR Sticker Clearly Displayed' },
  { key: 'uniform_ok', label: 'Driver Uniform & ID Badge Worn' },
  { key: 'vehicle_condition_ok', label: 'Vehicle Safety, Lights & Brakes OK' },
  { key: 'fare_chart_displayed', label: 'Standardized Fare Chart Displayed' },
];

const DEFAULT_CHECKLIST = CHECKLIST_ITEMS.reduce((acc, item) => {
  acc[item.key] = true;
  return acc;
}, {});

export default function InspectionsPage() {
  const toast = useToast();
  const [inspections, setInspections] = useState([]);
  const [drivers, setDrivers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [selectedDriverId, setSelectedDriverId] = useState('');
  const [selectedVehicleId, setSelectedVehicleId] = useState('');
  const [checklist, setChecklist] = useState({ ...DEFAULT_CHECKLIST });
  const [result, setResult] = useState('pass');
  const [remarks, setRemarks] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [insRes, drvRes] = await Promise.all([
        api.get('/api/police/inspections'),
        api.get('/api/police/drivers'),
      ]);
      setInspections(Array.isArray(insRes) ? insRes : insRes?.inspections || []);
      const dList = Array.isArray(drvRes) ? drvRes : drvRes?.drivers || [];
      setDrivers(dList);
    } catch (err) {
      toast.error(err.message || 'Failed to load inspections');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSelectDriver = (driverId) => {
    setSelectedDriverId(String(driverId));
    const found = drivers.find((d) => String(d.id) === String(driverId));
    if (found?.vehicle_id || found?.vehicle?.id) {
      setSelectedVehicleId(String(found.vehicle_id || found.vehicle?.id));
    } else {
      setSelectedVehicleId('');
    }
  };

  const handleQrScanned = async (token) => {
    try {
      const details = await api.get(`/api/verify/${encodeURIComponent(token)}/details`);
      const drvId = details?.driver?.id || details?.driver_id;
      const vehId = details?.vehicle?.id || details?.vehicle_id;
      if (drvId) {
        setSelectedDriverId(String(drvId));
        if (vehId) setSelectedVehicleId(String(vehId));
        toast.success(`Loaded ${details?.driver?.full_name || details?.driver_name || 'driver'} from QR scan.`);
      } else {
        toast.warning('QR matched, but no linked driver record found.');
      }
    } catch {
      try {
        const pub = await api.get(`/api/verify/${encodeURIComponent(token)}`);
        const match = drivers.find(
          (d) => d.driver_code === pub.driver_code || d.vehicle_reg_number === pub.vehicle_reg_number
        );
        if (match) {
          handleSelectDriver(match.id);
          toast.success(`Loaded ${match.full_name} from QR code.`);
        } else {
          toast.error('Unrecognised QR token for inspection.');
        }
      } catch (err) {
        toast.error(err.message || 'Unauthorised or unknown QR code.');
      }
    }
  };

  const toggleCheck = (key) => {
    setChecklist((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      const failedCount = Object.values(next).filter((v) => !v).length;
      if (failedCount === 0) setResult('pass');
      else if (failedCount <= 2) setResult('warning');
      else setResult('fail');
      return next;
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedDriverId || !selectedVehicleId) {
      toast.warning('Please select or scan a driver with a linked vehicle to inspect.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/api/police/inspections', {
        driver_id: Number(selectedDriverId),
        vehicle_id: Number(selectedVehicleId),
        checklist,
        result,
        remarks: remarks.trim(),
      });
      toast.success(`Inspection logged (${result.toUpperCase()}) and recorded in audit trail.`);
      setChecklist({ ...DEFAULT_CHECKLIST });
      setResult('pass');
      setRemarks('');
      await loadData();
    } catch (err) {
      toast.error(err.message || 'Failed to record inspection');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedDriver = drivers.find((d) => String(d.id) === String(selectedDriverId));
  const passedChecks = Object.values(checklist).filter(Boolean).length;

  return (
    <Layout title="Vehicle & Driver Inspections">
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Digital Vehicle &amp; Driver Inspections
          </h1>
          <p className="text-sm text-slate-500">
            Scan any auto QR sticker for instant roadside checks and log structured 6-point compliance reports.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={loadData} className="btn-secondary">
            <RefreshCw className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => setScannerOpen(true)} className="btn-amber">
            <QrCode className="h-4 w-4" />
            Scan Auto QR
          </button>
        </div>
      </div>

      {/* Inspection Form */}
      <form onSubmit={handleSubmit} className="civic-card p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="h-5 w-5 text-navy-900" />
            <h2 className="text-base font-bold text-slate-900">New 6-Point Inspection Checklist</h2>
          </div>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">
            {passedChecks} / 6 Passed
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="label-text">Driver &amp; Linked Auto *</label>
            <select
              required
              value={selectedDriverId}
              onChange={(e) => handleSelectDriver(e.target.value)}
              className="input-field"
            >
              <option value="">Select driver or click &quot;Scan Auto QR&quot;…</option>
              {drivers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.full_name} ({d.driver_code}) — {d.vehicle_reg_number || d.vehicle?.vehicle_reg_number || 'No auto'}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            {selectedDriver ? (
              <div className="w-full rounded-xl border border-navy-200 bg-navy-50/50 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <Car className="h-4 w-4 text-navy-800 shrink-0" />
                  <span className="font-mono font-bold text-navy-900 truncate">
                    {selectedDriver.vehicle_reg_number || selectedDriver.vehicle?.vehicle_reg_number || 'No vehicle'}
                  </span>
                  <span className="text-slate-600 truncate">• {selectedDriver.home_stand_name || 'Shivamogga'}</span>
                </div>
                <StatusBadge status={selectedDriver.registration_status} dot={false} />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="btn-secondary w-full"
              >
                <QrCode className="h-4 w-4 text-auto-600" />
                Pull Up via Camera / Image QR
              </button>
            )}
          </div>
        </div>

        {/* 6-Point Checklist Grid */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {CHECKLIST_ITEMS.map((item) => {
            const ok = checklist[item.key];
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => toggleCheck(item.key)}
                className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                  ok
                    ? 'border-emerald-200 bg-emerald-50/60 text-emerald-950'
                    : 'border-red-200 bg-red-50/70 text-red-950'
                }`}
              >
                {ok ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                ) : (
                  <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                )}
                <div>
                  <div className="text-xs font-bold leading-snug">{item.label}</div>
                  <div className={`mt-0.5 text-[11px] font-semibold ${ok ? 'text-emerald-700' : 'text-red-700'}`}>
                    {ok ? 'OK — Compliant' : 'Issue Flagged'}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label className="label-text">Inspection Result</label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { id: 'pass', label: 'Pass', activeClass: 'bg-emerald-600 text-white border-emerald-600' },
                { id: 'warning', label: 'Warning', activeClass: 'bg-amber-500 text-navy-950 border-amber-500' },
                { id: 'fail', label: 'Fail', activeClass: 'bg-red-600 text-white border-red-600' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setResult(opt.id)}
                  className={`rounded-xl border py-2.5 text-xs font-bold transition ${
                    result === opt.id
                      ? opt.activeClass
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
          <div className="md:col-span-2">
            <label className="label-text">Officer Remarks</label>
            <input
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Note meter seal number, missing sticker, or follow-up direction…"
              className="input-field"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={submitting} className="btn-primary">
            <Plus className="h-4 w-4" />
            {submitting ? 'Saving Inspection…' : 'Record Inspection Report'}
          </button>
        </div>
      </form>

      {/* Inspection History */}
      <div className="civic-card overflow-hidden">
        <div className="border-b border-slate-100 px-5 py-4 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">Inspection History ({inspections.length})</h2>
          <span className="text-xs text-slate-500">Latest roadside &amp; stand checks</span>
        </div>
        {loading ? (
          <LoadingSpinner label="Loading inspection records…" />
        ) : inspections.length === 0 ? (
          <EmptyState
            icon={ClipboardCheck}
            title="No inspections recorded yet"
            description="Scan an auto QR code above to log the first inspection."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Ref &amp; Date</th>
                  <th className="px-4 py-3">Driver &amp; Vehicle</th>
                  <th className="px-4 py-3">6-Point Summary</th>
                  <th className="px-4 py-3">Result</th>
                  <th className="px-4 py-3">Inspector &amp; Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {inspections.map((ins) => {
                  let cl = ins.checklist || {};
                  if (typeof ins.checklist_json === 'string') {
                    try {
                      cl = JSON.parse(ins.checklist_json);
                    } catch {
                      cl = {};
                    }
                  }
                  const okCount = CHECKLIST_ITEMS.filter((i) => Boolean(cl[i.key])).length;
                  return (
                    <tr key={ins.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3">
                        <div className="font-mono text-xs font-bold text-navy-900">{ins.inspection_ref}</div>
                        <div className="text-[11px] text-slate-500">{formatDateTime(ins.inspected_at || ins.created_at)}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{ins.driver_name || `Driver #${ins.driver_id}`}</div>
                        <div className="font-mono text-xs text-slate-500">{ins.vehicle_reg_number || `Vehicle #${ins.vehicle_id}`}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {CHECKLIST_ITEMS.map((item) => (
                            <span
                              key={item.key}
                              title={item.label}
                              className={`inline-block h-2.5 w-2.5 rounded-full ${
                                cl[item.key] ? 'bg-emerald-500' : 'bg-red-500'
                              }`}
                            />
                          ))}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1">{okCount}/6 items OK</div>
                      </td>
                      <td className="px-4 py-3">
                        <StatusBadge status={ins.result} />
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <div className="font-semibold text-slate-700">{ins.inspector_name || 'Traffic Police'}</div>
                        <div className="text-slate-500">{ins.remarks || '—'}</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScan={handleQrScanned}
        title="Scan Auto QR to Inspect"
      />
    </div>
    </Layout>
  );
}
