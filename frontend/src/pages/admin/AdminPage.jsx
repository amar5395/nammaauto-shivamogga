import React, { useCallback, useEffect, useState } from 'react';
import {
  Users,
  ScrollText,
  Settings,
  RefreshCw,
  Search,
  Save,
  ShieldCheck,
  PlugZap,
  Sparkles,
  CreditCard,
  Database,
  CheckCircle2,
  CircleDashed,
  CloudUpload,
  Wifi,
  Lock,
  HardDrive,
  Download,
  Activity,
} from 'lucide-react';
import api, { buildQuery } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useToast } from '../../lib/toast';
import { formatDateTime, humanizeLabel, ROLE_LABELS } from '../../lib/format';
import StatusBadge from '../../components/StatusBadge';
import LoadingSpinner from '../../components/LoadingSpinner';
import EmptyState from '../../components/EmptyState';
import Layout from '../../components/Layout';
import Tilt3DCard from '../../components/Tilt3DCard';

const TABS = [
  { id: 'users', label: 'Users & Roles', icon: Users },
  { id: 'audit', label: 'Audit Trail', icon: ScrollText },
  { id: 'settings', label: 'System Settings', icon: Settings },
  { id: 'integrations', label: 'API Integrations', icon: PlugZap },
  { id: 'database', label: 'Database Health', icon: HardDrive },
];

const SETTING_META = {
  max_auto_distance_km: {
    label: 'Maximum Auto Trip Distance (km)',
    hint: 'Trips exceeding this distance trigger an over-distance warning and automatic Traffic Police fine.',
    inputType: 'number',
    step: '0.5',
  },
  over_distance_fine_amount: {
    label: 'Over-Distance Fine (₹)',
    hint: 'Fine automatically logged in the Violations Registry when an auto crosses the max trip distance.',
    inputType: 'number',
    step: '50',
  },
  road_tortuosity_factor: {
    label: 'Road Tortuosity Factor',
    hint: 'Multiplier applied to straight-line Haversine distance to approximate road km.',
    inputType: 'number',
    step: '0.01',
  },
  avg_speed_kmph: {
    label: 'Average Auto Speed (km/h)',
    inputType: 'number',
    step: '1',
  },
  repeat_complaint_threshold: {
    label: 'Repeat Complaint Alert Threshold',
    inputType: 'number',
    step: '1',
  },
  permit_warning_days: {
    label: 'Permit Expiry Warning Window (days)',
    inputType: 'number',
    step: '1',
  },
  pickup_free_distance_m: {
    label: 'Pickup Free Zone Distance (meters)',
    hint: 'No driver approach convenience fee is charged within this distance.',
    inputType: 'number',
    step: '25',
  },
  pickup_fee_step_m: {
    label: 'Pickup Fee Distance Slab (meters)',
    hint: 'Each slab beyond the free zone adds the configured convenience fee (default: 250 m).',
    inputType: 'number',
    step: '50',
  },
  pickup_fee_per_step: {
    label: 'Pickup Convenience Fee per Slab (₹)',
    hint: 'Small convenience fee charged per slab for the driver to reach the exact pickup spot.',
    inputType: 'number',
    step: '1',
  },
  pickup_fee_max: {
    label: 'Pickup Convenience Fee Max Cap (₹)',
    hint: 'Maximum cap for pickup approach convenience fee.',
    inputType: 'number',
    step: '5',
  },
};

export default function AdminPage() {
  const { role } = useAuth();
  const isAdmin = role === 'admin';
  const toast = useToast();
  const [activeTab, setActiveTab] = useState(isAdmin ? 'users' : 'audit');

  const [users, setUsers] = useState([]);
  const [logs, setLogs] = useState([]);
  const [settings, setSettings] = useState([]);
  const [settingsDraft, setSettingsDraft] = useState({});
  const [loading, setLoading] = useState(false);

  const [auditSearch, setAuditSearch] = useState('');
  const [auditEntity, setAuditEntity] = useState('all');
  const [savingKey, setSavingKey] = useState('');

  const [integrations, setIntegrations] = useState(null);
  const [supaHealth, setSupaHealth] = useState(null);
  const [supaBusy, setSupaBusy] = useState('');
  const [keyDraft, setKeyDraft] = useState({
    GEMINI_API_KEY: '',
    RAZORPAY_KEY_ID: '',
    RAZORPAY_KEY_SECRET: '',
    SUPABASE_URL: '',
    SUPABASE_ANON_KEY: '',
    SUPABASE_SERVICE_ROLE_KEY: '',
  });
  const [savingIntegrations, setSavingIntegrations] = useState(false);

  const [dbHealth, setDbHealth] = useState(null);
  const [dbBackups, setDbBackups] = useState([]);
  const [dbBusy, setDbBusy] = useState('');

  const handleCreateBackup = async () => {
    setDbBusy('backup');
    try {
      const res = await api.post('/api/admin/db/backup', {});
      if (res?.ok) {
        toast.success(`Verified backup created (${res.size_kb} KB)`);
      } else {
        toast.warning('Backup created but integrity check returned a warning.');
      }
      await loadTab();
    } catch (err) {
      toast.error(err.message || 'Failed to create verified backup');
    } finally {
      setDbBusy('');
    }
  };

  const handleDownloadBackup = async (filename) => {
    setDbBusy(filename);
    try {
      await api.download(`/api/admin/db/backups/${encodeURIComponent(filename)}/download`, filename);
      toast.success(`Downloaded ${filename}`);
    } catch (err) {
      toast.error(err.message || 'Backup download failed');
    } finally {
      setDbBusy('');
    }
  };

  const handleSaveIntegrationKeys = async (e) => {
    e.preventDefault();
    const payloadKeys = {};
    Object.entries(keyDraft).forEach(([k, v]) => {
      if (String(v || '').trim()) payloadKeys[k] = String(v).trim();
    });
    if (Object.keys(payloadKeys).length === 0) {
      toast.warning('Paste at least one API key before saving.');
      return;
    }
    setSavingIntegrations(true);
    try {
      const res = await api.post('/api/admin/integrations/configure', { keys: payloadKeys });
      if (res?.status) setIntegrations(res.status);
      setKeyDraft({
        GEMINI_API_KEY: '',
        RAZORPAY_KEY_ID: '',
        RAZORPAY_KEY_SECRET: '',
        SUPABASE_URL: '',
        SUPABASE_ANON_KEY: '',
        SUPABASE_SERVICE_ROLE_KEY: '',
      });
      toast.success(res?.message || 'Keys saved & activated live!');
    } catch (err) {
      toast.error(err.message || 'Could not save keys (must be on http://127.0.0.1:8000 as Admin).');
    } finally {
      setSavingIntegrations(false);
    }
  };

  const loadTab = useCallback(async () => {
    setLoading(true);
    try {
      if (activeTab === 'users') {
        const res = await api.get('/api/admin/users');
        setUsers(Array.isArray(res) ? res : res?.users || []);
      } else if (activeTab === 'audit') {
        const qs = buildQuery({
          entity_type: auditEntity,
          search: auditSearch.trim(),
          limit: 100,
        });
        const res = await api.get(`/api/admin/audit-logs${qs}`);
        setLogs(Array.isArray(res) ? res : res?.items || res?.logs || res?.audit_logs || []);
      } else if (activeTab === 'settings') {
        const res = await api.get('/api/admin/settings');
        const list = Array.isArray(res)
          ? res
          : Array.isArray(res?.settings)
          ? res.settings
          : Object.entries(res?.settings || res || {}).map(([key, value]) => ({
              key,
              value: typeof value === 'object' ? value?.value : value,
              description: typeof value === 'object' ? value?.description : '',
            }));
        setSettings(list);
        const draft = {};
        list.forEach((s) => {
          draft[s.key] = String(s.value ?? '');
        });
        setSettingsDraft(draft);
      } else if (activeTab === 'integrations') {
        const res = await api.get('/api/integrations/status');
        setIntegrations(res);
      } else if (activeTab === 'database' && isAdmin) {
        const [healthRes, backupsRes] = await Promise.all([
          api.get('/api/admin/db/health'),
          api.get('/api/admin/db/backups'),
        ]);
        setDbHealth(healthRes);
        setDbBackups(backupsRes?.backups || []);
      }
    } catch (err) {
      toast.error(err.message || `Failed to load ${activeTab}`);
    } finally {
      setLoading(false);
    }
  }, [activeTab, auditEntity, auditSearch, toast]);

  const handleSupabaseHealth = async () => {
    setSupaBusy('health');
    try {
      const res = await api.post('/api/admin/supabase/health', {});
      setSupaHealth(res);
      if (res?.ok) {
        toast.success(res.message || 'Supabase connection healthy.');
      } else if (res?.configured === false) {
        toast.info(res.message || 'Supabase not configured yet — running local SQLite WAL.');
      } else {
        toast.warning(res?.message || 'Supabase health check returned a warning.');
      }
    } catch (err) {
      toast.error(err.message || 'Supabase health check failed');
    } finally {
      setSupaBusy('');
    }
  };

  const handleSupabaseSync = async () => {
    setSupaBusy('sync');
    try {
      const res = await api.post('/api/admin/supabase/sync-snapshot', {});
      if (res?.ok) {
        toast.success(res.message || 'Backup snapshot synced to Supabase Storage.');
      } else {
        toast.info(res?.message || 'Add Supabase credentials in backend/.env to sync snapshots.');
      }
    } catch (err) {
      toast.error(err.message || 'Snapshot sync failed');
    } finally {
      setSupaBusy('');
    }
  };

  useEffect(() => {
    loadTab();
  }, [loadTab]);

  const handleUserUpdate = async (userId, patch) => {
    try {
      await api.patch(`/api/admin/users/${userId}`, patch);
      toast.success('User account updated.');
      await loadTab();
    } catch (err) {
      toast.error(err.message || 'Could not update user');
    }
  };

  const handleSaveSetting = async (key) => {
    setSavingKey(key);
    try {
      await api.patch('/api/admin/settings', { settings: { [key]: settingsDraft[key] } });
      toast.success(`Updated "${humanizeLabel(key)}"`);
      await loadTab();
    } catch (err) {
      toast.error(err.message || 'Failed to update setting');
    } finally {
      setSavingKey('');
    }
  };

  const handleSaveAllSettings = async (e) => {
    e.preventDefault();
    setSavingKey('__all__');
    try {
      await api.patch('/api/admin/settings', { settings: settingsDraft });
      toast.success('All system settings saved.');
      await loadTab();
    } catch (err) {
      toast.error(err.message || 'Failed to save settings');
    } finally {
      setSavingKey('');
    }
  };

  return (
    <Layout title="System Administration">
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            System Administration
          </h1>
          <p className="text-sm text-slate-500">
            Manage RBAC user accounts, review immutable compliance audit logs, and configure Shivamogga portal parameters.
          </p>
        </div>
        <button type="button" onClick={loadTab} className="btn-secondary self-start">
          <RefreshCw className="h-4 w-4" /> Refresh
        </button>
      </div>

      {/* Tabs */}
      <div className="civic-card-3d p-1.5 inline-flex flex-wrap gap-1.5">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
                active
                  ? 'bg-gradient-to-b from-navy-800 to-navy-900 text-white shadow-[0_3px_0_0_#071828,0_6px_14px_rgba(15,41,66,0.28)] -translate-y-px'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className="h-4 w-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Tab Content: Users & Roles */}
      {activeTab === 'users' && (
        <div className="civic-card overflow-hidden">
          {!isAdmin ? (
            <div className="p-6 text-sm text-amber-800 bg-amber-50 flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 shrink-0" />
              Administrator privileges are required to modify user roles. Switch to the Audit Trail tab to view logs.
            </div>
          ) : loading ? (
            <LoadingSpinner label="Loading user directory…" />
          ) : users.length === 0 ? (
            <EmptyState icon={Users} title="No users found" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <tr>
                    <th className="px-5 py-3">User</th>
                    <th className="px-4 py-3">Email &amp; Phone</th>
                    <th className="px-4 py-3">Role (RBAC)</th>
                    <th className="px-4 py-3">Account Status</th>
                    <th className="px-5 py-3 text-right">Toggle Active</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((u) => {
                    const isActive = Boolean(u.is_active);
                    return (
                      <tr key={u.id} className="hover:bg-slate-50">
                        <td className="px-5 py-3.5">
                          <div className="font-bold text-slate-900">{u.full_name}</div>
                          <div className="text-[11px] text-slate-500">
                            {u.badge_number ? `Badge: ${u.badge_number}` : `ID #${u.id}`}
                            {u.is_demo ? ' • Demo Account' : ''}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-xs">
                          <div className="font-medium text-slate-800">{u.email}</div>
                          <div className="text-slate-500">{u.phone}</div>
                        </td>
                        <td className="px-4 py-3.5">
                          <select
                            value={u.role}
                            onChange={(e) => handleUserUpdate(u.id, { role: e.target.value })}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-navy-600 focus:outline-none"
                          >
                            {Object.entries(ROLE_LABELS).map(([k, lbl]) => (
                              <option key={k} value={k}>{lbl}</option>
                            ))}
                          </select>
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge status={isActive ? 'active' : 'suspended'} label={isActive ? 'Active' : 'Disabled'} />
                        </td>
                        <td className="px-5 py-3.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleUserUpdate(u.id, { is_active: !isActive })}
                            className={`rounded-lg px-3 py-1.5 text-xs font-semibold border transition ${
                              isActive
                                ? 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            }`}
                          >
                            {isActive ? 'Disable' : 'Enable'}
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
      )}

      {/* Tab Content: Audit Trail */}
      {activeTab === 'audit' && (
        <div className="space-y-4">
          <div className="civic-card p-4 grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="relative md:col-span-2">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Search actor name, action, entity ID, or details…"
                className="input-field pl-10"
              />
            </div>
            <select value={auditEntity} onChange={(e) => setAuditEntity(e.target.value)} className="input-field">
              <option value="all">All Entities</option>
              <option value="driver">Driver</option>
              <option value="vehicle">Vehicle</option>
              <option value="permit">Permit</option>
              <option value="fare_rule">Fare Rule</option>
              <option value="inspection">Inspection</option>
              <option value="violation">Violation</option>
              <option value="grievance">Grievance</option>
              <option value="trip">Trip</option>
              <option value="user">User</option>
              <option value="settings">Settings</option>
            </select>
          </div>

          <div className="civic-card overflow-hidden">
            {loading ? (
              <LoadingSpinner label="Loading immutable audit trail…" />
            ) : logs.length === 0 ? (
              <EmptyState icon={ScrollText} title="No audit logs matched" />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <tr>
                      <th className="px-5 py-3">Timestamp</th>
                      <th className="px-4 py-3">Actor</th>
                      <th className="px-4 py-3">Action</th>
                      <th className="px-4 py-3">Entity</th>
                      <th className="px-5 py-3">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {logs
                      .filter((l) => {
                        if (auditEntity !== 'all' && l.entity_type !== auditEntity) return false;
                        const q = auditSearch.trim().toLowerCase();
                        if (!q) return true;
                        return [l.actor_name, l.action, l.entity_type, l.entity_id, l.details_json]
                          .filter(Boolean)
                          .some((v) => String(v).toLowerCase().includes(q));
                      })
                      .map((log) => {
                        let detailsText = '';
                        if (log.details && typeof log.details === 'object') {
                          detailsText = Object.entries(log.details)
                            .map(([k, v]) => `${k}: ${v}`)
                            .join(' • ');
                        } else if (log.details_json) {
                          try {
                            const parsed = JSON.parse(log.details_json);
                            detailsText = Object.entries(parsed)
                              .map(([k, v]) => `${k}: ${v}`)
                              .join(' • ');
                          } catch {
                            detailsText = String(log.details_json);
                          }
                        }
                        return (
                          <tr key={log.id} className="hover:bg-slate-50 text-xs">
                            <td className="px-5 py-3 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                              {formatDateTime(log.created_at)}
                            </td>
                            <td className="px-4 py-3">
                              <div className="font-bold text-slate-900">{log.actor_name}</div>
                              <div className="text-[11px] text-slate-500 uppercase">{log.actor_role}</div>
                            </td>
                            <td className="px-4 py-3">
                              <span className="rounded-md bg-navy-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-navy-900">
                                {log.action}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-slate-700">
                              {humanizeLabel(log.entity_type)} {log.entity_id ? `#${log.entity_id}` : ''}
                            </td>
                            <td className="px-5 py-3 text-slate-600 max-w-md truncate" title={detailsText}>
                              {detailsText || '—'}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab Content: System Settings */}
      {activeTab === 'settings' && (
        <form onSubmit={handleSaveAllSettings} className="civic-card p-5 space-y-5">
          {!isAdmin ? (
            <div className="rounded-xl text-sm text-amber-800 bg-amber-50 p-4 flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 shrink-0" />
              Only System Administrators can edit global portal settings.
            </div>
          ) : loading ? (
            <LoadingSpinner label="Loading portal configuration…" />
          ) : (
            <>
              <div className="border-b border-slate-100 pb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-slate-900">Configurable Portal Parameters</h2>
                  <p className="text-xs text-slate-500">
                    Controls Haversine road tortuosity factor, repeat-offender alerts, permit expiry windows, and public banners.
                  </p>
                </div>
                <button type="submit" disabled={savingKey === '__all__'} className="btn-primary text-xs">
                  <Save className="h-4 w-4" />
                  {savingKey === '__all__' ? 'Saving…' : 'Save All'}
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {settings.map((s) => {
                  const meta = SETTING_META[s.key] || {};
                  const isLimitSetting =
                    s.key === 'max_auto_distance_km' || s.key === 'over_distance_fine_amount';
                  return (
                    <div
                      key={s.key}
                      className={`civic-card-3d rounded-xl border p-4 space-y-2 ${
                        isLimitSetting
                          ? 'border-red-200 bg-gradient-to-b from-red-50/70 to-white'
                          : 'border-slate-200 bg-gradient-to-b from-white to-slate-50/80'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <label className="text-xs font-bold text-navy-900 flex flex-wrap items-center gap-1.5">
                            <span>{meta.label || humanizeLabel(s.key)}</span>
                            {isLimitSetting && (
                              <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                                Limit Rule
                              </span>
                            )}
                          </label>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {s.description || meta.hint || `Config key: ${s.key}`}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={savingKey === s.key}
                          onClick={() => handleSaveSetting(s.key)}
                          className="rounded-lg border border-navy-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-navy-900 hover:bg-navy-50 shrink-0"
                        >
                          {savingKey === s.key ? 'Saving…' : 'Save'}
                        </button>
                      </div>
                      <input
                        type={meta.inputType || 'text'}
                        step={meta.step}
                        value={settingsDraft[s.key] ?? ''}
                        onChange={(e) =>
                          setSettingsDraft((prev) => ({ ...prev, [s.key]: e.target.value }))
                        }
                        className="input-field bg-white"
                      />
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </form>
      )}

      {/* Tab Content: API Integrations */}
      {activeTab === 'integrations' && (
        <div className="space-y-5">
          {loading && !integrations ? (
            <div className="civic-card-3d p-6">
              <LoadingSpinner label="Checking integration status…" />
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
                {/* Google Gemini AI Card */}
                <Tilt3DCard maxTilt={3} className="civic-card-3d p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <div className="icon-cube-3d flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-violet-50 border border-violet-200 text-violet-700">
                          <Sparkles className="h-5 w-5" />
                        </div>
                        <div>
                          <h3 className="text-sm font-extrabold text-slate-900">Google Gemini AI</h3>
                          <p className="font-mono text-[11px] text-slate-500">
                            {integrations?.gemini?.model || 'gemini-2.0-flash'}
                          </p>
                        </div>
                      </div>
                      {integrations?.gemini?.configured ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Live
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-[11px] font-bold text-slate-600">
                          <CircleDashed className="h-3.5 w-3.5" /> Local Fallback
                        </span>
                      )}
                    </div>

                    <div className="text-xs text-slate-600 space-y-1.5">
                      <div className="font-semibold text-slate-800">Capabilities</div>
                      <ul className="space-y-1 list-disc pl-4">
                        <li>Multilingual English / Kannada Turbo Q&amp;A fallback</li>
                        <li>Driving Licence, RC &amp; Permit OCR auto-fill</li>
                        <li>Strict Shivamogga legal &amp; 10 km limit grounding</li>
                      </ul>
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] font-mono text-slate-600">
                    Env: GEMINI_API_KEY • GEMINI_MODEL
                  </div>
                </Tilt3DCard>

                {/* Razorpay Test Mode Card */}
                <Tilt3DCard maxTilt={3} className="civic-card-3d p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <div className="icon-cube-3d flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 border border-sky-200 text-sky-700">
                          <CreditCard className="h-5 w-5" />
                        </div>
                        <div>
                          <h3 className="text-sm font-extrabold text-slate-900">Razorpay Test Mode</h3>
                          <p className="font-mono text-[11px] text-slate-500">
                            {integrations?.razorpay?.key_id_masked || 'Unconfigured'}
                          </p>
                        </div>
                      </div>
                      {integrations?.razorpay?.configured ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Live Test Mode
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-[11px] font-bold text-slate-600">
                          <CircleDashed className="h-3.5 w-3.5" /> Simulated Demo
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-full bg-navy-50 border border-navy-200 px-2.5 py-0.5 text-[10px] font-bold text-navy-900">
                        <Lock className="h-3 w-3" /> HMAC-SHA256 Verified
                      </span>
                      <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[10px] font-bold text-amber-900">
                        Server-Side Amount
                      </span>
                    </div>

                    <p className="text-xs text-slate-600">
                      Powers Turbo prepaid auto tickets and compoundable e-Challan payments with server-verified signatures.
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] font-mono text-slate-600">
                    Env: RAZORPAY_KEY_ID • RAZORPAY_KEY_SECRET
                  </div>
                </Tilt3DCard>

                {/* Supabase Cloud Card */}
                <Tilt3DCard maxTilt={3} className="civic-card-3d p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <div className="icon-cube-3d flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700">
                          <Database className="h-5 w-5" />
                        </div>
                        <div>
                          <h3 className="text-sm font-extrabold text-slate-900">Supabase Cloud</h3>
                          <p className="font-mono text-[11px] text-slate-500 truncate max-w-[160px]">
                            {integrations?.supabase?.url_host || 'Local SQLite WAL'}
                          </p>
                        </div>
                      </div>
                      {integrations?.supabase?.configured ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Configured
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-[11px] font-bold text-slate-600">
                          <CircleDashed className="h-3.5 w-3.5" /> SQLite WAL
                        </span>
                      )}
                    </div>

                    <div className="text-xs text-slate-600 space-y-1">
                      <div>
                        Backup bucket:{' '}
                        <code className="font-mono text-[11px] text-navy-900 bg-slate-100 px-1.5 py-0.5 rounded">
                          {integrations?.supabase?.backup_bucket || 'nammaauto-backups'}
                        </code>
                      </div>
                      {supaHealth && (
                        <div
                          className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold border ${
                            supaHealth.ok
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-amber-50 text-amber-900 border-amber-200'
                          }`}
                        >
                          {supaHealth.message || (supaHealth.ok ? 'Connection OK' : 'Not connected')}
                        </div>
                      )}
                    </div>

                    {isAdmin && (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={supaBusy === 'health'}
                          onClick={handleSupabaseHealth}
                          className="btn-secondary py-1.5 px-3 text-xs"
                        >
                          <Wifi className="h-3.5 w-3.5" />
                          {supaBusy === 'health' ? 'Testing…' : 'Test Connection'}
                        </button>
                        <button
                          type="button"
                          disabled={supaBusy === 'sync'}
                          onClick={handleSupabaseSync}
                          className="btn-emerald py-1.5 px-3 text-xs"
                        >
                          <CloudUpload className="h-3.5 w-3.5" />
                          {supaBusy === 'sync' ? 'Syncing…' : 'Sync Backup Snapshot'}
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] font-mono text-slate-600">
                    Env: SUPABASE_URL • SUPABASE_SERVICE_ROLE_KEY
                  </div>
                </Tilt3DCard>
              </div>

              {/* Easy Local Key Setup Form (127.0.0.1 Admin Only) */}
              {isAdmin && (
                <form
                  onSubmit={handleSaveIntegrationKeys}
                  className="civic-card-3d p-5 space-y-4 border-2 border-navy-200 bg-white"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                        <Lock className="h-4 w-4 text-emerald-600" />
                        Easy Setup — Paste Your API Keys Here
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Saves directly into <code className="font-mono">backend/.env</code> (gitignored) and activates immediately — no terminal, no hidden files, no restart needed! Leave any box blank to keep its existing value.
                      </p>
                    </div>
                    <button
                      type="submit"
                      disabled={savingIntegrations}
                      className="btn-emerald py-2 px-4 text-xs"
                    >
                      <Save className="h-4 w-4" />
                      {savingIntegrations ? 'Saving & Activating…' : 'Save & Activate Keys'}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                    {[
                      { key: 'GEMINI_API_KEY', label: 'Google Gemini API Key', ph: 'AIzaSy...' },
                      { key: 'RAZORPAY_KEY_ID', label: 'Razorpay Test Key ID', ph: 'rzp_test_...' },
                      { key: 'RAZORPAY_KEY_SECRET', label: 'Razorpay Test Key Secret', ph: 'Paste test secret…' },
                      { key: 'SUPABASE_URL', label: 'Supabase Project URL', ph: 'https://xxxx.supabase.co', type: 'text' },
                      { key: 'SUPABASE_ANON_KEY', label: 'Supabase Anon Key', ph: 'eyJ...' },
                      { key: 'SUPABASE_SERVICE_ROLE_KEY', label: 'Supabase Service Role Key', ph: 'eyJ...' },
                    ].map((f) => (
                      <div key={f.key}>
                        <label className="label-text">{f.label}</label>
                        <input
                          type={f.type || 'password'}
                          autoComplete="off"
                          value={keyDraft[f.key]}
                          onChange={(e) =>
                            setKeyDraft((prev) => ({ ...prev, [f.key]: e.target.value }))
                          }
                          placeholder={f.ph}
                          className="input-field font-mono text-xs"
                        />
                      </div>
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    For security, this form only accepts requests from <strong>localhost (127.0.0.1)</strong> by an authenticated Admin, and never displays saved secret values back to the browser.
                  </p>
                </form>
              )}

              {/* Safe Setup Guide */}
              <div className="civic-card-3d p-5 space-y-3 border-amber-200 bg-gradient-to-r from-amber-50/70 via-white to-slate-50">
                <div className="flex items-start gap-2.5">
                  <Lock className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
                  <div className="space-y-1 text-xs text-slate-700">
                    <div className="text-sm font-extrabold text-slate-900">
                      Safe Setup Guide — <code className="font-mono">backend/.env</code>
                    </div>
                    <p>
                      Configure optional live integrations locally by editing <code className="font-mono font-semibold">backend/.env</code> (copy from <code className="font-mono">backend/.env.example</code>) and restarting the FastAPI server.{' '}
                      <strong className="text-red-700">Never commit .env files or paste API secrets into chat.</strong>{' '}
                      This status endpoint never returns raw secret values.
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 text-[11px] font-mono text-navy-900">
                  {[
                    'GEMINI_API_KEY',
                    'GEMINI_MODEL',
                    'RAZORPAY_KEY_ID',
                    'RAZORPAY_KEY_SECRET',
                    'SUPABASE_URL',
                    'SUPABASE_ANON_KEY',
                    'SUPABASE_SERVICE_ROLE_KEY',
                    'SUPABASE_BACKUP_BUCKET',
                    'SUPABASE_EVIDENCE_BUCKET',
                    'DATABASE_URL',
                  ].map((envKey) => (
                    <div key={envKey} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold">
                      {envKey}=
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}
      {/* Tab Content: Database Health */}
      {activeTab === 'database' && (
        <div className="space-y-5">
          {!isAdmin ? (
            <div className="civic-card rounded-xl text-sm text-amber-800 bg-amber-50 p-4 flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 shrink-0" />
              Administrator privileges are required to view SQLite health diagnostics and manage verified backups.
            </div>
          ) : loading && !dbHealth ? (
            <div className="civic-card-3d p-6">
              <LoadingSpinner label="Running SQLite integrity & diagnostics check…" />
            </div>
          ) : dbHealth ? (
            <>
              <div className="civic-card-3d p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border border-emerald-200 bg-gradient-to-r from-emerald-50/70 via-white to-slate-50">
                <div className="flex items-start gap-3">
                  <div className="icon-cube-3d flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 border border-emerald-200 text-emerald-700">
                    <Database className="h-5 w-5" />
                  </div>
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-extrabold text-slate-900">
                        {dbHealth.engine} v{dbHealth.sqlite_version}
                      </h2>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold border ${
                          dbHealth.integrity_ok
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-red-50 text-red-700 border-red-200'
                        }`}
                      >
                        <Activity className="h-3 w-3" />
                        {dbHealth.integrity_ok ? 'Integrity OK' : `Issue: ${dbHealth.integrity_message}`}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Hardened local database with WAL journaling, strict foreign keys, composite query indexes, append-only immutability triggers, and atomic online backups.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={dbBusy === 'backup'}
                  onClick={handleCreateBackup}
                  className="btn-emerald py-2 px-4 text-xs self-start sm:self-center shrink-0"
                >
                  <Save className="h-4 w-4" />
                  {dbBusy === 'backup' ? 'Backing up…' : 'Create Verified Backup'}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                {[
                  {
                    label: 'Integrity Check',
                    value: dbHealth.integrity_ok ? 'OK' : 'WARN',
                    sub: dbHealth.integrity_message,
                    tone: dbHealth.integrity_ok ? 'text-emerald-700' : 'text-red-700',
                  },
                  {
                    label: 'FK Violations',
                    value: String(dbHealth.foreign_key_violations),
                    sub: 'foreign_keys = ON',
                    tone: dbHealth.foreign_key_violations === 0 ? 'text-emerald-700' : 'text-red-700',
                  },
                  {
                    label: 'Immutability Triggers',
                    value: `${dbHealth.immutability_triggers_count} Active`,
                    sub: 'Append-only logs',
                    tone: 'text-navy-900',
                  },
                  {
                    label: 'Journal Mode',
                    value: String(dbHealth.journal_mode).toUpperCase(),
                    sub: `sync=${dbHealth.synchronous} • ${dbHealth.busy_timeout_ms}ms`,
                    tone: 'text-sky-700',
                  },
                  {
                    label: 'Indexes / Tables',
                    value: `${dbHealth.indexes_count} / ${dbHealth.tables_count}`,
                    sub: `${dbHealth.total_rows} total rows`,
                    tone: 'text-violet-700',
                  },
                  {
                    label: 'DB / WAL Size',
                    value: `${dbHealth.db_size_kb} KB`,
                    sub: `WAL: ${dbHealth.wal_size_kb} KB`,
                    tone: 'text-slate-900',
                  },
                ].map((stat) => (
                  <div key={stat.label} className="civic-card-3d p-4 space-y-1">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      {stat.label}
                    </div>
                    <div className={`text-xl font-extrabold ${stat.tone}`}>{stat.value}</div>
                    <div className="text-[11px] text-slate-500 truncate" title={stat.sub}>
                      {stat.sub}
                    </div>
                  </div>
                ))}
              </div>

              {/* Active Immutability Triggers */}
              <div className="civic-card-3d p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                      <Lock className="h-4 w-4 text-emerald-600" />
                      Active Database-Level Immutability Triggers
                    </h3>
                    <p className="text-xs text-slate-500">
                      Blocks UPDATE and DELETE operations directly inside SQLite on audit trails and e-Challan evidence logs.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(dbHealth.immutability_triggers || []).map((trg) => (
                    <span
                      key={trg}
                      className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 font-mono text-[11px] font-bold text-emerald-800"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {trg}
                    </span>
                  ))}
                </div>
              </div>

              {/* Table Row Counts */}
              <div className="civic-card-3d p-5 space-y-3">
                <h3 className="text-sm font-extrabold text-slate-900">
                  Table Row Counts ({dbHealth.tables_count} tables • {dbHealth.total_rows} rows)
                </h3>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                  {Object.entries(dbHealth.table_counts || {}).map(([tbl, cnt]) => (
                    <div
                      key={tbl}
                      className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
                    >
                      <span className="font-mono text-[11px] text-slate-700 truncate" title={tbl}>
                        {tbl}
                      </span>
                      <span className="ml-2 rounded-md bg-white border border-slate-200 px-2 py-0.5 font-bold text-navy-900">
                        {cnt}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Verified Online Backups */}
              <div className="civic-card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Recent Verified Backups ({dbBackups.length})
                    </h3>
                    <p className="text-xs text-slate-500">
                      Atomic SQLite online snapshots stored in <code className="font-mono">backend/data/backups/</code> (latest 10 retained, gitignored).
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={dbBusy === 'backup'}
                    onClick={handleCreateBackup}
                    className="btn-secondary text-xs py-1.5 px-3"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {dbBusy === 'backup' ? 'Creating…' : 'Backup Now'}
                  </button>
                </div>
                {dbBackups.length === 0 ? (
                  <EmptyState
                    icon={HardDrive}
                    title="No backups yet"
                    description="Click 'Create Verified Backup' to take an atomic online SQLite snapshot with SHA-256 verification."
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        <tr>
                          <th className="px-5 py-3">Filename</th>
                          <th className="px-4 py-3">Created</th>
                          <th className="px-4 py-3">Size</th>
                          <th className="px-4 py-3">SHA-256</th>
                          <th className="px-5 py-3 text-right">Download</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {dbBackups.map((bak) => (
                          <tr key={bak.filename} className="hover:bg-slate-50">
                            <td className="px-5 py-3 font-mono font-semibold text-navy-900">
                              {bak.filename}
                            </td>
                            <td className="px-4 py-3 text-slate-600 whitespace-nowrap">
                              {formatDateTime(bak.created_at)}
                            </td>
                            <td className="px-4 py-3 font-semibold text-slate-800 whitespace-nowrap">
                              {bak.size_kb} KB
                            </td>
                            <td
                              className="px-4 py-3 font-mono text-[11px] text-slate-600"
                              title={bak.sha256}
                            >
                              {bak.sha256 ? `${bak.sha256.slice(0, 16)}…${bak.sha256.slice(-8)}` : '—'}
                            </td>
                            <td className="px-5 py-3 text-right">
                              <button
                                type="button"
                                disabled={dbBusy === bak.filename}
                                onClick={() => handleDownloadBackup(bak.filename)}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-navy-200 bg-white px-3 py-1.5 text-xs font-semibold text-navy-900 hover:bg-navy-50"
                              >
                                <Download className="h-3.5 w-3.5" />
                                {dbBusy === bak.filename ? 'Downloading…' : 'Download'}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      )}
    </div>
    </Layout>
  );
}
