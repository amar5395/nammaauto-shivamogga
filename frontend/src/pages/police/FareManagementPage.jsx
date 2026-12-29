import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  IndianRupee,
  History,
  CheckCircle2,
  Calculator,
  ArrowRight,
  Moon,
  Send,
  RefreshCw,
  AlertTriangle,
  Settings,
} from 'lucide-react';
import api from '../../lib/api';
import { useToast } from '../../lib/toast';
import {
  formatINR,
  formatDateTime,
  CITY_BUS_STAND,
} from '../../lib/format';
import LoadingSpinner from '../../components/LoadingSpinner';
import StatusBadge from '../../components/StatusBadge';
import Layout from '../../components/Layout';

// Default ≤10 km demo destination: JNNCE Campus Stand (Navule)
const JNNCE_PREVIEW_DEST = {
  name: 'JNNCE College',
  area: 'Navule',
  lat: 13.9675,
  lng: 75.5788,
};

// Haversine helper solely for instant client-side preview of the draft fare rule
function previewDistanceKm(lat1, lon1, lat2, lon2, factor = 1.28) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  const straight = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(straight * factor * 100) / 100;
}

export default function FareManagementPage() {
  const toast = useToast();
  const [current, setCurrent] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [publishing, setPublishing] = useState(false);

  const [previewNight, setPreviewNight] = useState(false);
  const [previewLuggage, setPreviewLuggage] = useState(0);
  const [previewWait, setPreviewWait] = useState(0);

  const [form, setForm] = useState({
    label: '',
    minimum_fare: 36,
    base_distance_km: 1.5,
    per_km_rate: 18,
    night_surcharge_pct: 50,
    night_start_hour: 22,
    night_end_hour: 5,
    waiting_per_min: 1.5,
    luggage_fee: 10,
    prepaid_fee: 5,
    notes: '',
  });

  const loadFares = useCallback(async () => {
    setLoading(true);
    try {
      const [curRes, histRes] = await Promise.all([
        api.get('/api/fares/current'),
        api.get('/api/fares/history'),
      ]);
      setCurrent(curRes);
      setHistory(Array.isArray(histRes) ? histRes : histRes?.history || histRes?.fares || []);
      if (curRes) {
        setForm({
          label: `Shivamogga Revision v${Number(curRes.version || 0) + 1}`,
          minimum_fare: curRes.minimum_fare ?? 36,
          base_distance_km: curRes.base_distance_km ?? 1.5,
          per_km_rate: curRes.per_km_rate ?? 18,
          night_surcharge_pct: curRes.night_surcharge_pct ?? 50,
          night_start_hour: curRes.night_start_hour ?? 22,
          night_end_hour: curRes.night_end_hour ?? 5,
          waiting_per_min: curRes.waiting_per_min ?? 1.5,
          luggage_fee: curRes.luggage_fee ?? 10,
          prepaid_fee: curRes.prepaid_fee ?? 5,
          notes: '',
        });
      }
    } catch (err) {
      toast.error(err.message || 'Failed to load fare structure');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadFares();
  }, [loadFares]);

  const computeFare = useCallback(
    (rule) => {
      if (!rule) return null;
      const dist = previewDistanceKm(
        CITY_BUS_STAND.lat,
        CITY_BUS_STAND.lng,
        JNNCE_PREVIEW_DEST.lat,
        JNNCE_PREVIEW_DEST.lng,
        1.28
      );
      const baseDist = Number(rule.base_distance_km || 0);
      const extraDist = Math.max(0, dist - baseDist);
      const baseFare = Number(rule.minimum_fare || 0);
      const distCharge = extraDist * Number(rule.per_km_rate || 0);
      const waitCharge = Number(previewWait || 0) * Number(rule.waiting_per_min || 0);
      const lugCharge = Number(previewLuggage || 0) * Number(rule.luggage_fee || 0);
      const prepaid = Number(rule.prepaid_fee || 0);
      const subtotal = baseFare + distCharge + waitCharge + lugCharge + prepaid;
      const nightSurcharge = previewNight
        ? (baseFare + distCharge) * (Number(rule.night_surcharge_pct || 0) / 100)
        : 0;
      return {
        dist,
        baseFare,
        extraDist: Math.round(extraDist * 100) / 100,
        distCharge,
        waitCharge,
        lugCharge,
        prepaid,
        nightSurcharge,
        total: Math.round(subtotal + nightSurcharge),
      };
    },
    [previewNight, previewLuggage, previewWait]
  );

  const currentPreview = useMemo(() => computeFare(current), [computeFare, current]);
  const draftPreview = useMemo(() => computeFare(form), [computeFare, form]);

  const handlePublish = async (e) => {
    e.preventDefault();
    setPublishing(true);
    try {
      await api.post('/api/police/fares', {
        label: form.label.trim() || 'Updated Standardized Tariff',
        minimum_fare: Number(form.minimum_fare),
        base_distance_km: Number(form.base_distance_km),
        per_km_rate: Number(form.per_km_rate),
        night_surcharge_pct: Number(form.night_surcharge_pct),
        night_start_hour: Number(form.night_start_hour),
        night_end_hour: Number(form.night_end_hour),
        waiting_per_min: Number(form.waiting_per_min),
        luggage_fee: Number(form.luggage_fee),
        prepaid_fee: Number(form.prepaid_fee),
        notes: form.notes.trim(),
      });
      toast.success('New standardized fare rule published. Historical versions preserved.');
      await loadFares();
    } catch (err) {
      toast.error(err.message || 'Failed to publish fare rule');
    } finally {
      setPublishing(false);
    }
  };

  if (loading && !current) {
    return (
      <Layout title="Fare Management">
        <LoadingSpinner label="Loading fare rules…" />
      </Layout>
    );
  }

  const diff =
    draftPreview && currentPreview ? draftPreview.total - currentPreview.total : 0;
  const maxDistanceKm = Number(current?.max_distance_km ?? 10);
  const overDistanceFine = Number(current?.over_distance_fine_amount ?? 500);
  const previewExceedsLimit = draftPreview ? draftPreview.dist > maxDistanceKm : false;
  const previewExcessKm = draftPreview
    ? Math.max(0, Math.round((draftPreview.dist - maxDistanceKm) * 100) / 100)
    : 0;

  return (
    <Layout title="Fare Management">
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Standardized Fare Management
          </h1>
          <p className="text-sm text-slate-500">
            Publish transparent tariff revisions approved by Shivamogga Traffic Police &amp; District Administration. Past versions stay immutable.
          </p>
        </div>
        <button type="button" onClick={loadFares} className="btn-secondary self-start">
          <RefreshCw className="h-4 w-4" /> Refresh
        </button>
      </div>

      {/* Active Rule Banner */}
      {current && (
        <div className="civic-card-3d hero-mesh-3d relative overflow-hidden rounded-2xl p-6 text-white shadow-elevated">
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-xs font-semibold text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" /> Active Fare Rule • v{current.version}
              </span>
              <h2 className="mt-2 text-xl font-extrabold">{current.label}</h2>
              <p className="text-xs text-slate-300 mt-0.5">
                Effective since {formatDateTime(current.effective_from)}
                {current.notes ? ` • ${current.notes}` : ''}
              </p>
            </div>
            <div className="text-right">
              <div className="text-xs uppercase tracking-wider text-slate-300">Minimum Fare</div>
              <div className="text-3xl font-extrabold text-auto-400">
                {formatINR(current.minimum_fare)}
              </div>
              <div className="text-xs text-slate-300">First {current.base_distance_km} km</div>
            </div>
          </div>

          <div className="relative z-10 mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              { label: 'Extra Per km', val: `${formatINR(current.per_km_rate, 2)}/km` },
              { label: 'Night Surcharge', val: `+${current.night_surcharge_pct}%` },
              { label: 'Night Hours', val: `${current.night_start_hour}:00–${current.night_end_hour}:00` },
              { label: 'Waiting Fee', val: `${formatINR(current.waiting_per_min, 2)}/min` },
              { label: 'Luggage Fee', val: `${formatINR(current.luggage_fee)}/pc` },
              { label: 'Prepaid Fee', val: formatINR(current.prepaid_fee) },
            ].map((item) => (
              <div key={item.label} className="rounded-xl bg-white/10 border border-white/10 backdrop-blur-sm px-3 py-2.5">
                <div className="text-[10px] uppercase tracking-wider text-slate-300">{item.label}</div>
                <div className="mt-0.5 text-sm font-bold text-white">{item.val}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Active Distance Limit & Fine Policy Banner */}
      <div className="rounded-2xl border border-red-200 bg-gradient-to-r from-red-50 via-amber-50/60 to-white p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between shadow-card">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 text-red-700 border border-red-200">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-extrabold text-red-950">
                Max Single-Trip Distance: {maxDistanceKm} km
              </span>
              <span className="rounded-full bg-red-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                Over-Distance Fine: {formatINR(overDistanceFine)}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-slate-700">
              Auto-rickshaw trips beyond <strong>{maxDistanceKm} km</strong> are automatically flagged on completion and recorded as a Traffic Police violation.
            </p>
          </div>
        </div>
        <Link to="/admin" className="btn-secondary text-xs py-2 px-3 shrink-0 self-start sm:self-center">
          <Settings className="h-3.5 w-3.5" /> Adjust in Settings
        </Link>
      </div>

      {/* Form + Live Impact Calculator */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <form onSubmit={handlePublish} className="civic-card p-5 space-y-4 xl:col-span-2">
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <IndianRupee className="h-5 w-5 text-navy-900" />
            <h2 className="text-base font-bold text-slate-900">Publish New Fare Rule Version</h2>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="label-text">Revision Label *</label>
              <input
                required
                value={form.label}
                onChange={(e) => setForm({ ...form, label: e.target.value })}
                placeholder="e.g. Shivamogga Official Revision 2027"
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Minimum Fare (₹)</label>
              <input
                required
                type="number"
                step="0.5"
                min="1"
                value={form.minimum_fare}
                onChange={(e) => setForm({ ...form, minimum_fare: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Base Distance (km)</label>
              <input
                required
                type="number"
                step="0.1"
                min="0.5"
                value={form.base_distance_km}
                onChange={(e) => setForm({ ...form, base_distance_km: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Per-km Rate (₹/km)</label>
              <input
                required
                type="number"
                step="0.5"
                min="1"
                value={form.per_km_rate}
                onChange={(e) => setForm({ ...form, per_km_rate: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Night Surcharge (%)</label>
              <input
                required
                type="number"
                step="1"
                min="0"
                max="150"
                value={form.night_surcharge_pct}
                onChange={(e) => setForm({ ...form, night_surcharge_pct: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Night Start Hour (0–23)</label>
              <input
                required
                type="number"
                min="0"
                max="23"
                value={form.night_start_hour}
                onChange={(e) => setForm({ ...form, night_start_hour: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Night End Hour (0–23)</label>
              <input
                required
                type="number"
                min="0"
                max="23"
                value={form.night_end_hour}
                onChange={(e) => setForm({ ...form, night_end_hour: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Waiting Charge (₹/min)</label>
              <input
                required
                type="number"
                step="0.25"
                min="0"
                value={form.waiting_per_min}
                onChange={(e) => setForm({ ...form, waiting_per_min: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Luggage Fee (₹/item)</label>
              <input
                required
                type="number"
                step="1"
                min="0"
                value={form.luggage_fee}
                onChange={(e) => setForm({ ...form, luggage_fee: e.target.value })}
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Prepaid Service Fee (₹)</label>
              <input
                required
                type="number"
                step="1"
                min="0"
                value={form.prepaid_fee}
                onChange={(e) => setForm({ ...form, prepaid_fee: e.target.value })}
                className="input-field"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="label-text">Effective Note / Notification Ref</label>
              <textarea
                rows={2}
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                placeholder="Reason for tariff revision, RTA notification reference, etc."
                className="input-field"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button type="submit" disabled={publishing} className="btn-primary">
              <Send className="h-4 w-4" />
              {publishing ? 'Publishing…' : 'Publish New Fare Rule'}
            </button>
          </div>
        </form>

        {/* Live Impact Preview */}
        <div className="civic-card-3d p-5 space-y-4">
          <div className="flex items-center gap-2.5 border-b border-slate-100 pb-3">
            <div className="icon-cube-3d flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 border border-amber-200 text-auto-600">
              <Calculator className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">Live Impact Preview</h2>
              <p className="text-[11px] text-slate-500">City Bus Stand → JNNCE College (Navule)</p>
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-700">City Bus Stand</span>
              <ArrowRight className="h-3.5 w-3.5 text-auto-600" />
              <span className="font-semibold text-slate-700">JNNCE College</span>
            </div>
            <div className="flex items-center justify-between pt-1.5 border-t border-slate-200/80">
              <span className="text-[11px] text-slate-500">
                {draftPreview ? `${draftPreview.dist.toFixed(2)} km road est.` : '—'}
              </span>
              {previewExceedsLimit ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700 border border-red-200">
                  <AlertTriangle className="h-3 w-3" /> &gt;{maxDistanceKm} km • {formatINR(overDistanceFine)} Fine
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 border border-emerald-200">
                  <CheckCircle2 className="h-3 w-3" /> Within {maxDistanceKm} km Limit
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div>
              <label className="text-slate-500 block mb-1">Wait (min)</label>
              <input
                type="number"
                min="0"
                value={previewWait}
                onChange={(e) => setPreviewWait(Number(e.target.value || 0))}
                className="input-field py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="text-slate-500 block mb-1">Luggage</label>
              <input
                type="number"
                min="0"
                value={previewLuggage}
                onChange={(e) => setPreviewLuggage(Number(e.target.value || 0))}
                className="input-field py-1.5 text-xs"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={previewNight}
              onChange={(e) => setPreviewNight(e.target.checked)}
              className="rounded border-slate-300 text-navy-900 focus:ring-navy-600"
            />
            <Moon className="h-3.5 w-3.5 text-indigo-600" /> Simulate Night Hours Surcharge
          </label>

          {draftPreview && currentPreview && (
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div className="flex justify-between text-xs text-slate-600">
                <span>Estimated Road Distance (1.28×)</span>
                <span className={`font-bold ${previewExceedsLimit ? 'text-red-700' : 'text-emerald-700'}`}>
                  {draftPreview.dist.toFixed(2)} km
                </span>
              </div>
              {previewExceedsLimit ? (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-900 space-y-1">
                  <div className="flex items-center gap-1.5 font-extrabold text-red-800">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    Exceeds {maxDistanceKm} km Auto Limit
                  </div>
                  <p>
                    Route is <strong>{previewExcessKm} km</strong> over the {maxDistanceKm} km authorized limit. A{' '}
                    <strong>{formatINR(overDistanceFine)} Traffic Police fine</strong> is auto-recorded upon completion.
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900 flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span>
                    Within {maxDistanceKm} km Limit — legal intra-city trip (no over-distance fine).
                  </span>
                </div>
              )}
              <div className="flex justify-between text-xs text-slate-600">
                <span>Current Fare (v{current?.version})</span>
                <span className="font-bold text-slate-800">{formatINR(currentPreview.total)}</span>
              </div>
              <div className="rounded-xl bg-navy-900 p-4 text-white">
                <div className="flex items-center justify-between">
                  <span className="text-xs text-slate-300">Proposed New Fare</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      diff > 0
                        ? 'bg-amber-400/20 text-amber-300'
                        : diff < 0
                        ? 'bg-emerald-400/20 text-emerald-300'
                        : 'bg-white/10 text-slate-200'
                    }`}
                  >
                    {diff === 0 ? 'No change' : `${diff > 0 ? '+' : ''}${formatINR(diff)}`}
                  </span>
                </div>
                <div className="mt-1 text-3xl font-extrabold text-auto-400">
                  {formatINR(draftPreview.total)}
                </div>
                <div className="mt-2 space-y-0.5 text-[11px] text-slate-300">
                  <div className="flex justify-between"><span>Base</span><span>{formatINR(draftPreview.baseFare, 2)}</span></div>
                  <div className="flex justify-between"><span>Extra ({draftPreview.extraDist} km)</span><span>{formatINR(draftPreview.distCharge, 2)}</span></div>
                  <div className="flex justify-between"><span>Wait + Luggage + Prepaid</span><span>{formatINR(draftPreview.waitCharge + draftPreview.lugCharge + draftPreview.prepaid, 2)}</span></div>
                  {previewNight && (
                    <div className="flex justify-between text-amber-300"><span>Night surcharge</span><span>{formatINR(draftPreview.nightSurcharge, 2)}</span></div>
                  )}
                </div>
              </div>
              <p className="text-[11px] text-slate-400">
                Preview uses Haversine × 1.28 road factor. Authoritative fare calculations always run server-side.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Historical Versions Table */}
      <div className="civic-card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-slate-100 px-5 py-4">
          <History className="h-4.5 w-4.5 text-navy-800" />
          <h2 className="text-sm font-bold text-slate-900">Historical Fare Versions Audit Table</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3">Version</th>
                <th className="px-4 py-3">Label &amp; Notes</th>
                <th className="px-4 py-3">Min / Base</th>
                <th className="px-4 py-3">Per km</th>
                <th className="px-4 py-3">Night / Wait / Lug / Prepaid</th>
                <th className="px-4 py-3">Effective From</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {history.map((h) => {
                const isAct = current && h.version === current.version;
                return (
                  <tr key={h.id || h.version} className={isAct ? 'bg-emerald-50/40' : 'hover:bg-slate-50'}>
                    <td className="px-5 py-3 font-mono font-bold text-navy-900">v{h.version}</td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{h.label}</div>
                      {h.notes && <div className="text-xs text-slate-500">{h.notes}</div>}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span className="font-bold">{formatINR(h.minimum_fare)}</span> / {h.base_distance_km} km
                    </td>
                    <td className="px-4 py-3 text-xs font-bold">{formatINR(h.per_km_rate, 2)}/km</td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      +{h.night_surcharge_pct}% • ₹{h.waiting_per_min}/m • ₹{h.luggage_fee} • ₹{h.prepaid_fee}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">{formatDateTime(h.effective_from)}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={isAct ? 'active' : 'closed'} label={isAct ? 'Active' : 'Archived'} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
    </Layout>
  );
}
