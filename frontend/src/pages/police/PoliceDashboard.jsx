import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Users,
  Car,
  Radio,
  Ticket,
  IndianRupee,
  AlertTriangle,
  ShieldAlert,
  Clock,
  CheckCircle2,
  ArrowRight,
  RefreshCw,
  Activity,
  FileWarning,
  ClipboardCheck,
  QrCode,
  MapPin,
  BarChart3,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import api from '../../lib/api';
import { useLiveEvents } from '../../lib/ws';
import { useToast } from '../../lib/toast';
import {
  formatINR,
  formatDate,
  formatTimeAgo,
  humanizeLabel,
  GRIEVANCE_CATEGORY_LABELS,
} from '../../lib/format';
import StatCard from '../../components/StatCard';
import StatusBadge from '../../components/StatusBadge';
import LoadingSpinner from '../../components/LoadingSpinner';
import EmptyState from '../../components/EmptyState';
import Layout from '../../components/Layout';
import Tilt3DCard from '../../components/Tilt3DCard';

const PIE_COLORS = ['#0f2942', '#f59e0b', '#dc2626', '#059669', '#0284c7', '#7c3aed', '#64748b'];

export default function PoliceDashboard() {
  const navigate = useNavigate();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [reports, setReports] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [liveFeed, setLiveFeed] = useState([]);

  const fetchDashboard = useCallback(
    async (silent = false) => {
      if (silent) setRefreshing(true);
      else setLoading(true);
      try {
        const [dashRes, reportRes] = await Promise.all([
          api.get('/api/police/dashboard'),
          api.get('/api/police/reports/summary').catch(() => null),
        ]);
        setData(dashRes);
        if (reportRes) setReports(reportRes);
      } catch (err) {
        toast.error(err.message || 'Failed to load command center data');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    fetchDashboard(false);
  }, [fetchDashboard]);

  const handleWsEvent = useCallback(
    (evt) => {
      if (!evt?.type) return;
      const entry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: evt.type,
        message:
          evt.payload?.message ||
          evt.payload?.trip_ref ||
          evt.payload?.complaint_ref ||
          evt.payload?.driver_code ||
          humanizeLabel(evt.type),
        ts: evt.ts || new Date().toISOString(),
        live: true,
      };
      setLiveFeed((prev) => [entry, ...prev].slice(0, 12));
      if (
        [
          'booking_created',
          'trip_updated',
          'grievance_created',
          'grievance_updated',
          'driver_status',
          'inspection_recorded',
          'violation_recorded',
          'fare_updated',
        ].includes(evt.type)
      ) {
        fetchDashboard(true);
      }
    },
    [fetchDashboard]
  );

  const { connected } = useLiveEvents(handleWsEvent, true);

  if (loading && !data) {
    return (
      <Layout title="Traffic Police Command Center">
        <LoadingSpinner label="Loading Traffic Police Command Center…" />
      </Layout>
    );
  }

  const totals = data?.totals || data?.kpis || data || {};
  const totalDrivers = totals.total_drivers ?? totals.drivers_total ?? 0;
  const activeDrivers = totals.active_drivers ?? totals.verified_drivers ?? 0;
  const pendingDrivers = totals.pending_drivers ?? 0;
  const suspendedDrivers = totals.suspended_drivers ?? 0;
  const activeVehicles = totals.active_vehicles ?? totals.verified_vehicles ?? totals.total_vehicles ?? 0;
  const onlineDrivers = totals.online_drivers ?? 0;
  const totalBookings = totals.total_bookings ?? totals.total_trips ?? 0;
  const completedTrips = totals.completed_trips ?? 0;
  const totalFare = totals.total_fare_revenue ?? totals.total_revenue ?? totals.total_fare ?? 0;
  const avgFare = totals.avg_fare ?? totals.average_fare ?? 0;
  const pendingComplaints =
    totals.pending_complaints ?? totals.open_grievances ?? totals.pending_grievances ?? 0;
  const resolvedComplaints =
    totals.resolved_complaints ?? totals.resolved_grievances ?? 0;
  const maxDistanceKm = Number(totals.max_distance_km ?? 10);
  const overDistanceFineAmount = Number(totals.over_distance_fine_amount ?? 500);
  const overDistanceViolationsCount = Number(totals.over_distance_violations_count ?? 0);
  const overDistanceFinesTotal = Number(totals.over_distance_fines_total ?? 0);
  const overLimitTripsCount = Number(totals.over_limit_trips_count ?? 0);

  const expiringAlerts = data?.expiring_permits || data?.expiring_alerts || [];
  const repeatOffenders = data?.repeat_offenders || [];
  const standStats = (data?.stand_stats || data?.stands || []).map((s) => ({
    ...s,
    shortName: (s.stand_name || s.name || 'Stand').replace(/ Auto Stand| Gate| Bus Stand/gi, '').slice(0, 14),
    trips: Number(s.trip_count ?? s.trips ?? s.completed_trips ?? 0),
    revenue: Number(s.revenue ?? s.total_fare ?? 0),
    online: Number(s.online_autos ?? s.online_drivers ?? s.available_autos ?? 0),
    capacity: Number(s.capacity ?? 0),
  }));

  const rawCategoryBreakdown =
    reports?.complaints_by_category ||
    reports?.category_breakdown ||
    data?.complaints_by_category ||
    data?.grievance_categories ||
    [];
  const complaintCategories = Array.isArray(rawCategoryBreakdown)
    ? rawCategoryBreakdown.map((item) => ({
        name: GRIEVANCE_CATEGORY_LABELS[item.category || item.name] || humanizeLabel(item.category || item.name),
        value: Number(item.count ?? item.value ?? 0),
      })).filter((x) => x.value > 0)
    : Object.entries(rawCategoryBreakdown).map(([k, v]) => ({
        name: GRIEVANCE_CATEGORY_LABELS[k] || humanizeLabel(k),
        value: Number(v || 0),
      })).filter((x) => x.value > 0);

  const recentAudit = data?.recent_activity || data?.recent_audit || data?.audit_logs || [];

  const combinedFeed = [
    ...liveFeed,
    ...recentAudit.map((a, idx) => ({
      id: a.id || `audit-${idx}`,
      type: a.action || a.event_type || 'activity',
      message:
        a.summary ||
        a.message ||
        `${a.actor_name || 'Officer'} • ${humanizeLabel(a.action || 'action')} ${a.entity_type ? `(${humanizeLabel(a.entity_type)})` : ''}`,
      ts: a.created_at || a.ts,
      live: false,
    })),
  ].slice(0, 12);

  return (
    <Layout title="Traffic Police Command Center">
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="hero-mesh-3d relative overflow-hidden rounded-2xl p-5 sm:p-6 text-white shadow-elevated">
        <div className="relative z-10 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-auto-300 backdrop-blur-sm border border-white/10">
                <span className={`h-2 w-2 rounded-full ${connected ? 'bg-emerald-400 animate-pulse' : 'bg-slate-400'}`} />
                {connected ? 'Live Monitoring Active' : 'Connecting Live Feed…'}
              </span>
              <span className="rounded-full bg-auto-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-auto-200 border border-auto-400/20">
                Shivamogga Traffic Police • PS 6 Demo
              </span>
            </div>
            <h1 className="mt-2 text-2xl sm:text-3xl font-extrabold tracking-tight drop-shadow-sm">
              Traffic Police Command Center
            </h1>
            <p className="mt-1 text-sm text-slate-300">
              Unified oversight for verified auto drivers, permits, standardized fares, inspections, and passenger safety.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => fetchDashboard(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white backdrop-blur-sm transition hover:bg-white/20"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <Link to="/police/registrations" className="btn-amber text-xs py-2 px-3.5">
              Review Pending ({pendingDrivers})
            </Link>
            <Link
              to="/police/inspections"
              className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-navy-900 shadow-sm transition hover:bg-slate-100"
            >
              <QrCode className="h-3.5 w-3.5" />
              Scan &amp; Inspect
            </Link>
          </div>
        </div>
      </div>

      {/* Primary KPI Row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <StatCard
          label="Registered Drivers"
          value={totalDrivers}
          sublabel={`${activeDrivers} active • ${pendingDrivers} pending • ${suspendedDrivers} suspended`}
          icon={Users}
          tone="navy"
          onClick={() => navigate('/police/registrations')}
        />
        <StatCard
          label="Verified Vehicles"
          value={activeVehicles}
          sublabel="Linked to QR-verified auto permits"
          icon={Car}
          tone="emerald"
          onClick={() => navigate('/police/permits')}
        />
        <StatCard
          label="Drivers Online Now"
          value={onlineDrivers}
          sublabel="Click to view live autos & customer trips →"
          icon={Radio}
          tone="sky"
          trend={connected ? 'Live' : undefined}
          onClick={() => navigate('/police/live-tracking')}
        />
        <StatCard
          label="Prepaid Bookings & Trips"
          value={totalBookings}
          sublabel={`${completedTrips} completed trips recorded`}
          icon={Ticket}
          tone="amber"
          onClick={() => navigate('/police/reports')}
        />
        <StatCard
          label="Fare Volume & Avg Fare"
          value={formatINR(totalFare)}
          sublabel={`Average fare ${formatINR(avgFare, 2)} per trip`}
          icon={IndianRupee}
          tone="emerald"
          onClick={() => navigate('/police/fares')}
        />
        <StatCard
          label="Safety Grievances"
          value={`${pendingComplaints} Open`}
          sublabel={`${resolvedComplaints} resolved / closed`}
          icon={ShieldAlert}
          tone={pendingComplaints > 0 ? 'red' : 'slate'}
          onClick={() => navigate('/police/grievances')}
        />
      </div>

      {/* 10 km Distance Limit & Over-Distance Enforcement Banner */}
      <Tilt3DCard maxTilt={3} className="civic-card-3d rounded-2xl border border-red-200 bg-gradient-to-r from-red-50 via-amber-50/70 to-white p-4 sm:p-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-start gap-3">
            <div className="icon-cube-3d flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-red-200 bg-red-100 text-red-700">
              <FileWarning className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-extrabold text-red-950">
                  Over-Distance Enforcement (&gt;{maxDistanceKm} km Auto Limit)
                </h2>
                <span className="rounded-full bg-red-600 px-2.5 py-0.5 text-[11px] font-bold text-white shadow-sm">
                  {formatINR(overDistanceFineAmount)} Fine Rule
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-700">
                Single trips exceeding <strong>{maxDistanceKm} km</strong> are auto-flagged on completion and logged as a Traffic Police violation.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-xl border border-red-200/80 bg-white/90 px-3.5 py-2 text-center shadow-sm">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Violations</div>
              <div className="text-lg font-extrabold text-red-700 tabular-nums">{overDistanceViolationsCount}</div>
            </div>
            <div className="rounded-xl border border-amber-200/80 bg-white/90 px-3.5 py-2 text-center shadow-sm">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">&gt;{maxDistanceKm} km Trips</div>
              <div className="text-lg font-extrabold text-amber-800 tabular-nums">{overLimitTripsCount}</div>
            </div>
            <div className="rounded-xl border border-red-200/80 bg-white/90 px-3.5 py-2 text-center shadow-sm">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Fines Logged</div>
              <div className="text-lg font-extrabold text-navy-900 tabular-nums">{formatINR(overDistanceFinesTotal)}</div>
            </div>
            <Link
              to="/police/violations"
              className="btn-danger text-xs py-2.5 px-3.5 shrink-0"
            >
              View Violations <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </Tilt3DCard>

      {/* Alerts Row: Expiring Permits + Repeat Offenders */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Expiring Permits */}
        <div className="civic-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <div className="flex items-center gap-2.5">
              <div className="icon-cube-3d flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-700 border border-amber-200">
                <Clock className="h-4.5 w-4.5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">Expiring Permits &amp; Licences (30 Days)</h2>
                <p className="text-xs text-slate-500">Proactive renewal &amp; compliance monitoring</p>
              </div>
            </div>
            <Link to="/police/permits" className="text-xs font-semibold text-navy-800 hover:underline inline-flex items-center gap-1">
              Manage <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
            {expiringAlerts.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500 flex flex-col items-center gap-2">
                <CheckCircle2 className="h-6 w-6 text-emerald-500" />
                No permits or licences expiring within 30 days.
              </div>
            ) : (
              expiringAlerts.map((item, idx) => (
                <div key={item.id || item.vehicle_id || idx} className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-slate-50">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 truncate">
                        {item.driver_name || item.full_name || 'Auto Driver'}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                        {item.vehicle_reg_number || item.permit_number || '—'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {item.alert_type || item.doc_type || 'Permit'} expires{' '}
                      <span className="font-semibold text-slate-700">
                        {formatDate(item.valid_until || item.expiry_date || item.permit_expiry || item.license_expiry)}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <StatusBadge
                      status={Number(item.days_left ?? item.days_remaining ?? 1) < 0 ? 'expired' : 'expiring_soon'}
                      label={
                        item.days_left !== undefined || item.days_remaining !== undefined
                          ? Number(item.days_left ?? item.days_remaining) < 0
                            ? `${Math.abs(Number(item.days_left ?? item.days_remaining))}d overdue`
                            : `${item.days_left ?? item.days_remaining}d left`
                          : 'Expiring'
                      }
                    />
                    <Link
                      to="/police/permits"
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-navy-800 hover:bg-navy-50"
                    >
                      Renew
                    </Link>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Repeat Offenders */}
        <div className="civic-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <div className="flex items-center gap-2.5">
              <div className="icon-cube-3d flex h-9 w-9 items-center justify-center rounded-xl bg-red-50 text-red-700 border border-red-200">
                <AlertTriangle className="h-4.5 w-4.5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900">Repeat Offenders (≥2 Complaints)</h2>
                <p className="text-xs text-slate-500">Flagged for officer review before enforcement</p>
              </div>
            </div>
            <Link to="/police/violations" className="text-xs font-semibold text-red-700 hover:underline inline-flex items-center gap-1">
              Enforcement <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto">
            {repeatOffenders.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500 flex flex-col items-center gap-2">
                <CheckCircle2 className="h-6 w-6 text-emerald-500" />
                No repeat offenders currently flagged.
              </div>
            ) : (
              repeatOffenders.map((off, idx) => (
                <div key={off.driver_id || idx} className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-red-50/30">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 truncate">
                        {off.driver_name || off.full_name || 'Unknown Driver'}
                      </span>
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                        {off.vehicle_reg_number || off.driver_code || '—'}
                      </span>
                      {off.registration_status && <StatusBadge status={off.registration_status} />}
                    </div>
                    <p className="mt-0.5 text-xs text-red-700 font-medium">
                      {off.complaint_count ?? off.grievance_count ?? 0} complaints
                      {off.violation_count ? ` • ${off.violation_count} violations` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Link
                      to={`/police/grievances?driver_id=${off.driver_id || ''}`}
                      className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                    >
                      Inspect Queue
                    </Link>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <Tilt3DCard maxTilt={3} className="civic-card-3d p-5 xl:col-span-2">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">Stand-Wise Trips &amp; Revenue</h2>
              <p className="text-xs text-slate-500">Completed prepaid demand across authorized Shivamogga stands</p>
            </div>
            <Link to="/police/reports" className="text-xs font-semibold text-navy-800 hover:underline inline-flex items-center gap-1">
              Full Analytics <BarChart3 className="h-3.5 w-3.5" />
            </Link>
          </div>
          {standStats.length === 0 ? (
            <EmptyState title="No stand trip data yet" description="Bookings will populate stand-wise metrics automatically." />
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={standStats.slice(0, 8)} margin={{ top: 8, right: 12, left: 0, bottom: 24 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="shortName" tick={{ fontSize: 11, fill: '#475569' }} angle={-18} textAnchor="end" height={48} />
                  <YAxis yAxisId="left" tick={{ fontSize: 11, fill: '#475569' }} allowDecimals={false} />
                  <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: '#059669' }} tickFormatter={(v) => `₹${v}`} />
                  <Tooltip
                    formatter={(value, name) => (name === 'Revenue (₹)' ? formatINR(value) : value)}
                    contentStyle={{ borderRadius: 12, borderColor: '#cbd5e1', fontSize: 12 }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar yAxisId="left" dataKey="trips" name="Trips" fill="#0f2942" radius={[6, 6, 0, 0]} />
                  <Bar yAxisId="right" dataKey="revenue" name="Revenue (₹)" fill="#f59e0b" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Tilt3DCard>

        <Tilt3DCard maxTilt={3} className="civic-card-3d p-5">
          <div className="mb-4">
            <h2 className="text-base font-bold text-slate-900">Complaints by Category</h2>
            <p className="text-xs text-slate-500">AI-assisted + officer-verified classification</p>
          </div>
          {complaintCategories.length === 0 ? (
            <EmptyState icon={ShieldAlert} title="No complaints categorized" description="Category distribution will appear once grievances are filed." />
          ) : (
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={complaintCategories}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="44%"
                    innerRadius={48}
                    outerRadius={78}
                    paddingAngle={3}
                  >
                    {complaintCategories.map((_, idx) => (
                      <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{ borderRadius: 12, borderColor: '#cbd5e1', fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </Tilt3DCard>
      </div>

      {/* Bottom Row: Stand-Wise Operations Table + Live Activity Feed */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        <div className="civic-card overflow-hidden xl:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <div className="flex items-center gap-2">
              <MapPin className="h-4.5 w-4.5 text-navy-800" />
              <h2 className="text-sm font-bold text-slate-900">Stand-Wise Live Operations</h2>
            </div>
            <span className="text-xs text-slate-500">{standStats.length} authorized stands</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Stand</th>
                  <th className="px-4 py-3 text-center">Online Autos</th>
                  <th className="px-4 py-3 text-center">Trips</th>
                  <th className="px-4 py-3 text-right">Fare Revenue</th>
                  <th className="px-4 py-3 text-center">Type</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {standStats.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-8 text-center text-slate-500 text-sm">
                      No authorized stand records available.
                    </td>
                  </tr>
                ) : (
                  standStats.map((st, i) => (
                    <tr key={st.stand_id || st.id || i} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3">
                        <div className="font-semibold text-slate-900">{st.stand_name || st.name}</div>
                        <div className="text-xs text-slate-500">{st.area || st.code || 'Shivamogga'}</div>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                          {st.online} / {st.capacity || '—'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center font-semibold text-slate-800 tabular-nums">
                        {st.trips}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-navy-900 tabular-nums">
                        {formatINR(st.revenue)}
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            st.is_prepaid !== 0 ? 'bg-navy-50 text-navy-800' : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {st.is_prepaid !== 0 ? 'Prepaid' : 'Standard'}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="civic-card overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <div className="flex items-center gap-2">
              <Activity className="h-4.5 w-4.5 text-auto-600" />
              <h2 className="text-sm font-bold text-slate-900">Live Activity Feed</h2>
            </div>
            <Link to="/admin" className="text-xs font-semibold text-navy-800 hover:underline">
              Full Audit
            </Link>
          </div>
          <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
            {combinedFeed.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                Waiting for bookings, inspections, or grievances…
              </div>
            ) : (
              combinedFeed.map((evt) => (
                <div key={evt.id} className="px-5 py-3 hover:bg-slate-50">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                      {evt.live && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />}
                      {humanizeLabel(evt.type)}
                    </p>
                    <span className="text-[11px] text-slate-400 shrink-0">{formatTimeAgo(evt.ts)}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600 line-clamp-2">{evt.message}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Quick Action Footer Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Link to="/police/fares" className="civic-card p-4 flex items-center gap-3 hover:border-auto-400 transition">
          <IndianRupee className="h-5 w-5 text-auto-600 shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900">Fare Rules</div>
            <div className="text-[11px] text-slate-500 truncate">Publish &amp; version rates</div>
          </div>
        </Link>
        <Link to="/police/inspections" className="civic-card p-4 flex items-center gap-3 hover:border-emerald-400 transition">
          <ClipboardCheck className="h-5 w-5 text-emerald-600 shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900">Inspections</div>
            <div className="text-[11px] text-slate-500 truncate">6-point QR checks</div>
          </div>
        </Link>
        <Link to="/police/violations" className="civic-card p-4 flex items-center gap-3 hover:border-red-300 transition">
          <FileWarning className="h-5 w-5 text-red-600 shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900">Violations</div>
            <div className="text-[11px] text-slate-500 truncate">Challans &amp; enforcement</div>
          </div>
        </Link>
        <Link to="/police/reports" className="civic-card p-4 flex items-center gap-3 hover:border-navy-300 transition">
          <BarChart3 className="h-5 w-5 text-navy-800 shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900">Reports &amp; PDF</div>
            <div className="text-[11px] text-slate-500 truncate">Export CSV &amp; compliance</div>
          </div>
        </Link>
      </div>
    </div>
    </Layout>
  );
}
