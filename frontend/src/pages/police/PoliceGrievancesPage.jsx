import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ShieldAlert,
  Sparkles,
  AlertTriangle,
  RefreshCw,
  Search,
  Download,
  Clock,
  IndianRupee,
  FileText,
} from 'lucide-react';
import api, { buildQuery } from '../../lib/api';
import { useLiveEvents } from '../../lib/ws';
import { useToast } from '../../lib/toast';
import {
  formatINR,
  formatDateTime,
  humanizeLabel,
  GRIEVANCE_CATEGORY_LABELS,
} from '../../lib/format';
import StatusBadge from '../../components/StatusBadge';
import Modal from '../../components/Modal';
import LoadingSpinner from '../../components/LoadingSpinner';
import EmptyState from '../../components/EmptyState';
import Layout from '../../components/Layout';

const STATUS_OPTIONS = ['submitted', 'acknowledged', 'under_investigation', 'resolved', 'dismissed'];
const SEVERITY_OPTIONS = ['low', 'medium', 'high', 'critical'];

export default function PoliceGrievancesPage() {
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const [grievances, setGrievances] = useState([]);
  const [loading, setLoading] = useState(true);

  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [search, setSearch] = useState('');
  const driverIdFilter = searchParams.get('driver_id') || '';

  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [editStatus, setEditStatus] = useState('acknowledged');
  const [editCategory, setEditCategory] = useState('overcharging');
  const [officerNotes, setOfficerNotes] = useState('');
  const [resolutionSummary, setResolutionSummary] = useState('');
  const [saving, setSaving] = useState(false);

  const loadGrievances = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQuery({
        status: statusFilter,
        category: categoryFilter,
        severity: severityFilter,
        driver_id: driverIdFilter,
        search: search.trim(),
      });
      const res = await api.get(`/api/grievances${qs}`);
      setGrievances(Array.isArray(res) ? res : res?.grievances || []);
    } catch (err) {
      toast.error(err.message || 'Failed to load grievance queue');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, categoryFilter, severityFilter, driverIdFilter, search, toast]);

  useEffect(() => {
    const t = setTimeout(loadGrievances, 180);
    return () => clearTimeout(t);
  }, [loadGrievances]);

  useLiveEvents((evt) => {
    if (evt?.type === 'grievance_created' || evt?.type === 'grievance_updated') {
      loadGrievances();
    }
  }, true);

  const openDetail = async (id) => {
    setSelectedId(id);
    setDetail(null);
    setDetailLoading(true);
    try {
      const res = await api.get(`/api/grievances/${id}`);
      const g = res.grievance || res;
      setDetail(res);
      setEditStatus(g.status || 'acknowledged');
      setEditCategory(g.category || 'other');
      setOfficerNotes(g.officer_notes || '');
      setResolutionSummary(g.resolution_summary || '');
    } catch (err) {
      toast.error(err.message || 'Could not load complaint details');
      setSelectedId(null);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleUpdate = async (e) => {
    e.preventDefault();
    if (!selectedId) return;
    setSaving(true);
    try {
      await api.patch(`/api/grievances/${selectedId}`, {
        status: editStatus,
        category: editCategory,
        officer_notes: officerNotes.trim(),
        resolution_summary: resolutionSummary.trim(),
      });
      toast.success('Grievance updated & reporter notified.');
      await loadGrievances();
      await openDetail(selectedId);
    } catch (err) {
      toast.error(err.message || 'Failed to update grievance');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadEvidence = async (doc) => {
    try {
      await api.download(`/api/documents/${doc.id}/file`, doc.original_filename || `evidence-${doc.id}`);
    } catch (err) {
      toast.error(err.message || 'Could not open evidence file');
    }
  };

  const g = detail?.grievance || detail;
  const timeline = detail?.timeline || detail?.events || [];
  const evidence = detail?.documents || detail?.evidence || [];

  let matchedKeywords = [];
  if (g) {
    if (Array.isArray(g.ai_keywords)) matchedKeywords = g.ai_keywords;
    else if (typeof g.ai_keywords_json === 'string') {
      try {
        matchedKeywords = JSON.parse(g.ai_keywords_json);
      } catch {
        matchedKeywords = [];
      }
    }
  }

  return (
    <Layout title="Public Grievance Queue">
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Public Grievance Resolution Queue
          </h1>
          <p className="text-sm text-slate-500">
            Review citizen safety &amp; fare complaints. AI-assisted categories require officer verification before enforcement.
          </p>
        </div>
        <button type="button" onClick={loadGrievances} className="btn-secondary self-start">
          <RefreshCw className="h-4 w-4" /> Refresh
        </button>
      </div>

      {/* Filters */}
      <div className="civic-card p-4 grid grid-cols-1 gap-3 md:grid-cols-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Ref no., description, auto reg…"
            className="input-field pl-10"
          />
        </div>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="input-field">
          <option value="all">All Statuses</option>
          {STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>{humanizeLabel(s)}</option>
          ))}
        </select>
        <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="input-field">
          <option value="all">All Categories</option>
          {Object.entries(GRIEVANCE_CATEGORY_LABELS).map(([k, lbl]) => (
            <option key={k} value={k}>{lbl}</option>
          ))}
        </select>
        <select value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value)} className="input-field">
          <option value="all">All Severities</option>
          {SEVERITY_OPTIONS.map((s) => (
            <option key={s} value={s}>{humanizeLabel(s)}</option>
          ))}
        </select>
      </div>

      {/* Queue List */}
      <div className="space-y-3">
        {loading ? (
          <div className="civic-card p-6"><LoadingSpinner label="Loading grievances…" /></div>
        ) : grievances.length === 0 ? (
          <div className="civic-card p-6">
            <EmptyState
              icon={ShieldAlert}
              title="No complaints in this view"
              description="Try clearing your filters to see all citizen grievances."
            />
          </div>
        ) : (
          grievances.map((item) => {
            const isRepeat = Boolean(item.repeat_alert_flag || Number(item.driver_complaint_count || 0) >= 2);
            const hasFareDiff = item.charged_amount != null && item.expected_amount != null;
            return (
              <div
                key={item.id}
                onClick={() => openDetail(item.id)}
                className={`civic-card cursor-pointer p-4 sm:p-5 transition hover:border-navy-300 ${
                  isRepeat ? 'border-l-4 border-l-red-500' : ''
                }`}
              >
                <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-extrabold text-navy-900 bg-navy-50 px-2 py-0.5 rounded">
                        {item.complaint_ref}
                      </span>
                      <StatusBadge status={item.status} />
                      <StatusBadge status={item.severity} label={`Severity: ${humanizeLabel(item.severity)}`} dot={false} />
                      <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 border border-violet-200 px-2 py-0.5 text-[11px] font-semibold text-violet-800">
                        <Sparkles className="h-3 w-3" />
                        AI-Assisted: {GRIEVANCE_CATEGORY_LABELS[item.ai_suggested_category || item.category] || humanizeLabel(item.category)}
                      </span>
                      {isRepeat && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-700">
                          <AlertTriangle className="h-3 w-3" /> Repeat Complaint Driver
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-slate-800 line-clamp-2">{item.description}</p>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                      <span>Reporter: <strong className="text-slate-700">{item.reporter_name || 'Citizen'}</strong></span>
                      {(item.driver_name || item.driver_code_ref) && (
                        <span>Driver: <strong className="text-slate-700">{item.driver_name || item.driver_code_ref}</strong></span>
                      )}
                      {(item.vehicle_reg_number || item.vehicle_reg_ref) && (
                        <span className="font-mono font-semibold text-navy-900">
                          {item.vehicle_reg_number || item.vehicle_reg_ref}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" /> {formatDateTime(item.created_at)}</span>
                    </div>
                  </div>
                  <div className="flex flex-row lg:flex-col items-end justify-between gap-2 shrink-0">
                    {hasFareDiff && (
                      <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-1.5 text-right">
                        <div className="text-[10px] font-bold uppercase text-red-700 flex items-center justify-end gap-1">
                          <IndianRupee className="h-2.5 w-2.5" /> Fare Discrepancy
                        </div>
                        <div className="text-xs font-extrabold text-red-800">
                          Charged {formatINR(item.charged_amount)} vs {formatINR(item.expected_amount)}
                        </div>
                      </div>
                    )}
                    <button type="button" className="btn-primary text-xs py-1.5 px-3">
                      Review &amp; Act
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Grievance Review Modal */}
      <Modal
        open={Boolean(selectedId)}
        onClose={() => setSelectedId(null)}
        title={g ? `Grievance ${g.complaint_ref}` : 'Grievance Review'}
        subtitle={g ? `${GRIEVANCE_CATEGORY_LABELS[g.category] || humanizeLabel(g.category)} • ${formatDateTime(g.created_at)}` : ''}
        size="xl"
      >
        {detailLoading || !g ? (
          <LoadingSpinner label="Loading grievance dossier…" />
        ) : (
          <div className="space-y-5">
            {/* AI Disclaimer Banner */}
            <div className="rounded-xl border border-violet-200 bg-violet-50 p-3.5 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-2.5">
                <Sparkles className="h-4.5 w-4.5 text-violet-700 shrink-0 mt-0.5" />
                <div className="text-xs text-violet-950">
                  <span className="font-bold">AI-assisted category suggestion:</span>{' '}
                  {GRIEVANCE_CATEGORY_LABELS[g.ai_suggested_category || g.category] || humanizeLabel(g.ai_suggested_category || g.category)}
                  {g.ai_confidence != null && ` (${Math.round(Number(g.ai_confidence) * 100)}% confidence)`}
                  . <span className="font-semibold">Officer review required before enforcement.</span>
                </div>
              </div>
              {matchedKeywords.length > 0 && (
                <div className="flex flex-wrap gap-1 mt-1 sm:mt-0">
                  {matchedKeywords.map((kw) => (
                    <span key={kw} className="rounded bg-white px-1.5 py-0.5 text-[10px] font-semibold text-violet-800 border border-violet-200">
                      {kw}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {Boolean(g.repeat_alert_flag) && (
              <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800 flex items-center gap-2 font-semibold">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                Repeat offender alert triggered on this driver/vehicle. Verify prior complaints before closing.
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-slate-200 p-4 space-y-2 text-xs">
                <h4 className="font-bold uppercase tracking-wider text-slate-500">Complaint Details</h4>
                <p className="text-sm text-slate-800 leading-relaxed">{g.description}</p>
                <div className="pt-2 border-t border-slate-100 grid grid-cols-2 gap-2">
                  <div><span className="text-slate-500 block">Reporter</span><span className="font-semibold">{g.reporter_name} ({g.reporter_phone || '—'})</span></div>
                  <div><span className="text-slate-500 block">Location</span><span className="font-semibold">{g.incident_location || '—'}</span></div>
                  <div><span className="text-slate-500 block">Driver</span><span className="font-semibold">{g.driver_name || g.driver_code_ref || '—'}</span></div>
                  <div><span className="text-slate-500 block">Vehicle</span><span className="font-mono font-bold text-navy-900">{g.vehicle_reg_number || g.vehicle_reg_ref || '—'}</span></div>
                </div>
              </div>

              <div className="space-y-4">
                {g.charged_amount != null || g.expected_amount != null ? (
                  <div className="rounded-xl border border-red-200 bg-red-50/70 p-4">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-red-800 mb-2">Fare Comparison</h4>
                    <div className="flex items-center justify-between text-sm">
                      <div>
                        <div className="text-xs text-red-700">Charged</div>
                        <div className="text-xl font-extrabold text-red-800">{formatINR(g.charged_amount)}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-xs text-emerald-700">Standardized Expected</div>
                        <div className="text-xl font-extrabold text-emerald-800">{formatINR(g.expected_amount)}</div>
                      </div>
                    </div>
                  </div>
                ) : null}

                <div className="rounded-xl border border-slate-200 p-4">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1.5">
                    <FileText className="h-3.5 w-3.5" /> Evidence Attachments ({evidence.length})
                  </h4>
                  {evidence.length === 0 ? (
                    <p className="text-xs text-slate-400">No evidence files uploaded.</p>
                  ) : (
                    <div className="space-y-2">
                      {evidence.map((doc) => (
                        <div key={doc.id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs border border-slate-200">
                          <span className="truncate font-medium text-slate-800">{doc.original_filename}</span>
                          <button
                            type="button"
                            onClick={() => handleDownloadEvidence(doc)}
                            className="inline-flex items-center gap-1 rounded bg-white border border-slate-300 px-2 py-1 font-semibold text-navy-900 hover:bg-slate-100 shrink-0"
                          >
                            <Download className="h-3 w-3" /> Open
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Officer Action Form */}
            <form onSubmit={handleUpdate} className="rounded-2xl border-2 border-navy-100 bg-navy-50/40 p-4 space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="label-text">Workflow Status</label>
                  <select value={editStatus} onChange={(e) => setEditStatus(e.target.value)} className="input-field">
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>{humanizeLabel(s)}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label-text">Verified Category</label>
                  <select value={editCategory} onChange={(e) => setEditCategory(e.target.value)} className="input-field">
                    {Object.entries(GRIEVANCE_CATEGORY_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>{lbl}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="label-text">Officer Investigation Notes</label>
                <textarea
                  rows={2}
                  value={officerNotes}
                  onChange={(e) => setOfficerNotes(e.target.value)}
                  placeholder="Record verification call, stand CCTV check, or driver hearing…"
                  className="input-field"
                />
              </div>
              <div>
                <label className="label-text">Resolution Summary (visible to complainant)</label>
                <textarea
                  rows={2}
                  value={resolutionSummary}
                  onChange={(e) => setResolutionSummary(e.target.value)}
                  placeholder="Final action taken (e.g., refund ordered, challan issued, dismissed after review)…"
                  className="input-field"
                />
              </div>
              <div className="flex justify-end">
                <button type="submit" disabled={saving} className="btn-primary">
                  {saving ? 'Updating…' : 'Save Officer Decision'}
                </button>
              </div>
            </form>

            {/* Timeline */}
            {timeline.length > 0 && (
              <div className="rounded-xl border border-slate-200 p-4">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">Case Timeline</h4>
                <ol className="space-y-2 border-l-2 border-slate-200 pl-4">
                  {timeline.map((ev, i) => (
                    <li key={ev.id || i} className="text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">{ev.actor_name || 'System'}</span>
                        <span className="text-slate-400">{formatDateTime(ev.created_at)}</span>
                      </div>
                      <p className="text-slate-600">{ev.message}</p>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
    </Layout>
  );
}
