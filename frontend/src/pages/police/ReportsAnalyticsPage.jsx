import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Download,
  FileSpreadsheet,
  FileText,
  RefreshCw,
  TrendingUp,
  MapPin,
  ShieldCheck,
  AlertTriangle,
  ArrowRight,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import api from '../../lib/api';
import { useToast } from '../../lib/toast';
import { formatINR, humanizeLabel, GRIEVANCE_CATEGORY_LABELS } from '../../lib/format';
import StatCard from '../../components/StatCard';
import LoadingSpinner from '../../components/LoadingSpinner';
import EmptyState from '../../components/EmptyState';
import Layout from '../../components/Layout';

const PIE_COLORS = ['#0f2942', '#f59e0b', '#dc2626', '#059669', '#0284c7', '#7c3aed', '#64748b'];
const CSV_TYPES = [
  { id: 'trips', label: 'Trips CSV' },
  { id: 'drivers', label: 'Drivers CSV' },
  { id: 'complaints', label: 'Complaints CSV' },
  { id: 'violations', label: 'Violations CSV' },
  { id: 'fares', label: 'Fares CSV' },
];

export default function ReportsAnalyticsPage() {
  const toast = useToast();
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState('');

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/api/police/reports/summary');
      setSummary(res);
    } catch (err) {
      toast.error(err.message || 'Failed to load analytics report');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const handleDownloadPdf = async () => {
    setExporting('pdf');
    try {
      await api.download(
        '/api/police/reports/export.pdf',
        `nammaauto-shivamogga-report-${new Date().toISOString().slice(0, 10)}.pdf`
      );
      toast.success('Official PDF compliance report downloaded.');
    } catch (err) {
      toast.error(err.message || 'PDF export failed');
    } finally {
      setExporting('');
    }
  };

  const handleDownloadCsv = async (type) => {
    setExporting(type);
    try {
      await api.download(
        `/api/police/reports/export.csv?type=${type}`,
        `nammaauto-${type}-${new Date().toISOString().slice(0, 10)}.csv`
      );
      toast.success(`${humanizeLabel(type)} CSV exported.`);
    } catch (err) {
      toast.error(err.message || `Failed to export ${type} CSV`);
    } finally {
      setExporting('');
    }
  };

  if (loading && !summary) {
    return (
      <Layout title="Reports & Analytics">
        <LoadingSpinner label="Generating operational analytics…" />
      </Layout>
    );
  }

  const dailyTrend = (summary?.daily_trends || summary?.daily_trips || summary?.daily_trend || []).map((d) => ({
    date: String(d.date || d.day || '').slice(5),
    trips: Number(d.trips ?? d.trip_count ?? 0),
    revenue: Number(d.revenue ?? d.fare_total ?? 0),
  }));

  const standHotspots = (summary?.stand_stats || summary?.stand_utilization || summary?.demand_hotspots || []).map((s) => ({
    name: (s.stand_name || s.name || s.route || 'Stand').replace(/ Auto Stand| Bus Stand| Gate/gi, '').slice(0, 15),
    trips: Number(s.trips ?? s.trip_count ?? 0),
    revenue: Number(s.revenue ?? s.total_fare ?? 0),
  }));

  const rawCats = summary?.category_breakdown || summary?.complaints_by_category || [];
  const categories = Array.isArray(rawCats)
    ? rawCats.map((c) => ({
        name: GRIEVANCE_CATEGORY_LABELS[c.category || c.name] || humanizeLabel(c.category || c.name),
        value: Number(c.count ?? c.value ?? 0),
      }))
    : Object.entries(rawCats).map(([k, v]) => ({
        name: GRIEVANCE_CATEGORY_LABELS[k] || humanizeLabel(k),
        value: Number(v || 0),
      }));

  const driverPerf = summary?.driver_performance || summary?.driver_ratings || [];
  const kpis = summary?.kpis || summary?.compliance_rates || summary?.overview || {};
  const activeDriverRate = kpis.total_drivers
    ? Math.round((Number(kpis.active_drivers || 0) / Number(kpis.total_drivers)) * 100)
    : Number(kpis.active_driver_pct ?? 0);
  const expiringAlertsCount = Number(kpis.expiring_alerts_count ?? (summary?.expiring_permits?.length || 0));
  const permitCompliance = kpis.total_vehicles
    ? Math.max(0, Math.round(((Number(kpis.total_vehicles) - expiringAlertsCount) / Number(kpis.total_vehicles)) * 100))
    : Number(kpis.permit_compliance_pct ?? 100);
  const maxDistanceKm = Number(kpis.max_distance_km ?? 10);
  const overDistanceFineAmount = Number(kpis.over_distance_fine_amount ?? 500);
  const overLimitTripsCount = Number(kpis.over_limit_trips_count ?? 0);
  const overDistanceViolationsCount = Number(kpis.over_distance_violations_count ?? 0);
  const overDistanceFinesTotal = Number(kpis.over_distance_fines_total ?? 0);

  return (
    <Layout title="Reports & Analytics">
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Reports &amp; Compliance Analytics
          </h1>
          <p className="text-sm text-slate-500">
            Operational trends, fare volume, stand demand hotspots, and one-click PDF/CSV exports for Traffic Police review.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={loadReports} className="btn-secondary">
            <RefreshCw className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={exporting === 'pdf'}
            onClick={handleDownloadPdf}
            className="btn-primary"
          >
            <FileText className="h-4 w-4" />
            {exporting === 'pdf' ? 'Generating PDF…' : 'Download PDF Report'}
          </button>
        </div>
      </div>

      {/* Export Toolbar */}
      <div className="civic-card-3d p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600">
          <div className="icon-cube-3d flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700">
            <FileSpreadsheet className="h-4 w-4" />
          </div>
          Export Raw Data (CSV)
        </div>
        <div className="flex flex-wrap gap-2">
          {CSV_TYPES.map((csv) => (
            <button
              key={csv.id}
              type="button"
              disabled={exporting === csv.id}
              onClick={() => handleDownloadCsv(csv.id)}
              className="btn-secondary py-1.5 px-3 text-xs"
            >
              <Download className="h-3.5 w-3.5 text-navy-800" />
              {exporting === csv.id ? 'Exporting…' : csv.label}
            </button>
          ))}
        </div>
      </div>

      {/* Compliance KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Active Driver Rate"
          value={`${activeDriverRate}%`}
          sublabel={`${kpis.active_drivers ?? 0} of ${kpis.total_drivers ?? 0} approved`}
          icon={ShieldCheck}
          tone="emerald"
        />
        <StatCard
          label="Permit Health"
          value={`${permitCompliance}%`}
          sublabel={`${expiringAlertsCount} expiring / overdue alerts`}
          icon={MapPin}
          tone="navy"
        />
        <StatCard
          label="Inspection Pass Rate"
          value={`${Number(kpis.compliance_rate_pct ?? kpis.inspection_pass_pct ?? 0).toFixed(0)}%`}
          sublabel={`${kpis.total_inspections ?? 0} total 6-point checks`}
          icon={TrendingUp}
          tone="amber"
        />
        <StatCard
          label="Complaint Resolution"
          value={`${Number(kpis.resolution_rate_pct ?? kpis.complaint_resolution_pct ?? 0).toFixed(0)}%`}
          sublabel={`${kpis.resolved_complaints ?? 0} of ${kpis.total_complaints ?? 0} resolved`}
          icon={AlertTriangle}
          tone="sky"
        />
      </div>

      {/* Over-Distance (>10 km) Compliance Card */}
      <div className="civic-card-3d border-red-200/80 bg-gradient-to-r from-red-50/90 via-white to-amber-50/50 p-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-red-600" />
              <h2 className="text-base font-extrabold text-slate-900">
                Over-Distance (&gt;{maxDistanceKm} km) Compliance
              </h2>
              <span className="rounded-full bg-red-600 px-2.5 py-0.5 text-[11px] font-bold text-white">
                {formatINR(overDistanceFineAmount)} Fine Rule
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-600">
              Tracks trips exceeding Shivamogga&apos;s {maxDistanceKm} km single-trip auto limit and auto-recorded Traffic Police fines.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-xl border border-amber-200 bg-white px-4 py-2.5 text-center min-w-[110px]">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">&gt;{maxDistanceKm} km Trips</div>
              <div className="text-xl font-extrabold text-amber-800 tabular-nums">{overLimitTripsCount}</div>
            </div>
            <div className="rounded-xl border border-red-200 bg-white px-4 py-2.5 text-center min-w-[110px]">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Violations</div>
              <div className="text-xl font-extrabold text-red-700 tabular-nums">{overDistanceViolationsCount}</div>
            </div>
            <div className="rounded-xl border border-red-200 bg-white px-4 py-2.5 text-center min-w-[125px]">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Fines Total</div>
              <div className="text-xl font-extrabold text-navy-900 tabular-nums">{formatINR(overDistanceFinesTotal)}</div>
            </div>
            <Link to="/police/violations" className="btn-danger text-xs py-2.5 px-3.5">
              Enforcement <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <div className="civic-card-3d p-5">
          <h2 className="text-base font-bold text-slate-900">Daily Trips &amp; Revenue Trend</h2>
          <p className="text-xs text-slate-500 mb-4">Prepaid trip demand and standardized fare collection</p>
          {dailyTrend.length === 0 ? (
            <EmptyState title="No daily trend data" description="Trips over time will render here." />
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={dailyTrend} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
                  <defs>
                    <linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#0f2942" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#0f2942" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis yAxisId="left" tick={{ fontSize: 11, fill: '#475569' }} allowDecimals={false} />
                  <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: '#059669' }} tickFormatter={(v) => `₹${v}`} />
                  <Tooltip
                    formatter={(value, name) => (name === 'Revenue (₹)' ? formatINR(value) : value)}
                    contentStyle={{ borderRadius: 12, borderColor: '#cbd5e1', fontSize: 12 }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Area yAxisId="right" type="monotone" dataKey="revenue" name="Revenue (₹)" stroke="#0f2942" fill="url(#revGrad)" strokeWidth={2} />
                  <Area yAxisId="left" type="monotone" dataKey="trips" name="Trips" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.12} strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="civic-card-3d p-5">
          <h2 className="text-base font-bold text-slate-900">Stand Demand Hotspots</h2>
          <p className="text-xs text-slate-500 mb-4">Trip volume across Shivamogga authorized stands</p>
          {standHotspots.length === 0 ? (
            <EmptyState title="No stand hotspot data" description="Bookings per stand will render here." />
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={standHotspots.slice(0, 8)} margin={{ top: 8, right: 12, left: 0, bottom: 24 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#475569' }} angle={-18} textAnchor="end" height={48} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} allowDecimals={false} />
                  <Tooltip contentStyle={{ borderRadius: 12, borderColor: '#cbd5e1', fontSize: 12 }} />
                  <Bar dataKey="trips" name="Trips" fill="#f59e0b" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <div className="civic-card-3d p-5">
          <h2 className="text-base font-bold text-slate-900">Complaint Category Breakdown</h2>
          <p className="text-xs text-slate-500 mb-4">Distribution by citizen safety category</p>
          {categories.length === 0 ? (
            <EmptyState title="No complaints recorded" />
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie data={categories} dataKey="value" nameKey="name" cx="50%" cy="45%" innerRadius={44} outerRadius={74} paddingAngle={3}>
                    {categories.map((_, idx) => (
                      <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{ borderRadius: 12, borderColor: '#cbd5e1', fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="civic-card-3d overflow-hidden xl:col-span-2">
          <div className="border-b border-slate-100 px-5 py-4">
            <h2 className="text-base font-bold text-slate-900">Driver Rating vs. Complaint Performance</h2>
            <p className="text-xs text-slate-500">Identify top-performing drivers and repeat-complaint risks</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Driver</th>
                  <th className="px-4 py-3 text-center">Trips</th>
                  <th className="px-4 py-3 text-center">Avg Rating</th>
                  <th className="px-4 py-3 text-center">Complaints</th>
                  <th className="px-4 py-3 text-center">Violations</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {driverPerf.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-8 text-center text-slate-500 text-xs">
                      No driver performance records available.
                    </td>
                  </tr>
                ) : (
                  driverPerf.map((d, i) => {
                    const complaints = Number(d.complaint_count ?? d.complaints ?? 0);
                    return (
                      <tr key={d.driver_id || i} className={complaints >= 2 ? 'bg-red-50/40' : 'hover:bg-slate-50'}>
                        <td className="px-5 py-3">
                          <div className="font-semibold text-slate-900">{d.driver_name || d.full_name}</div>
                          <div className="font-mono text-xs text-slate-500">{d.vehicle_reg_number || d.driver_code || '—'}</div>
                        </td>
                        <td className="px-4 py-3 text-center font-semibold tabular-nums">{d.completed_trips ?? d.trip_count ?? d.trips ?? 0}</td>
                        <td className="px-4 py-3 text-center font-bold text-amber-700">★ {Number(d.rating_avg || 0).toFixed(1)}</td>
                        <td className="px-4 py-3 text-center">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-xs font-bold ${
                              complaints >= 2
                                ? 'bg-red-100 text-red-700'
                                : complaints === 1
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {complaints}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-center text-xs font-semibold text-slate-700">
                          {d.violation_count ?? d.violations ?? 0}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
    </Layout>
  );
}
