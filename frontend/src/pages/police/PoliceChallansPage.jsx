import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  ShieldAlert,
  Camera,
  FileText,
  Download,
  RefreshCw,
  Search,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Scale,
  Clock,
  Hash,
  Upload,
  Gavel,
  Eye,
  Lock,
  ExternalLink,
} from 'lucide-react';
import api, { buildQuery } from '../../lib/api';
import { useLiveEvents } from '../../lib/ws';
import { useToast } from '../../lib/toast';
import { formatINR, formatDate, formatDateTime, humanizeLabel } from '../../lib/format';
import Layout from '../../components/Layout';
import StatCard from '../../components/StatCard';
import Modal from '../../components/Modal';
import LoadingSpinner from '../../components/LoadingSpinner';
import EmptyState from '../../components/EmptyState';
import Tilt3DCard from '../../components/Tilt3DCard';

const CHALLAN_STATUS_STYLE = {
  detected: 'bg-slate-100 text-slate-700 border-slate-300',
  pending_officer_review: 'bg-amber-50 text-amber-900 border-amber-300',
  officer_rejected: 'bg-slate-100 text-slate-600 border-slate-300',
  issued: 'bg-sky-50 text-sky-800 border-sky-300',
  contested: 'bg-orange-50 text-orange-800 border-orange-300',
  under_hearing: 'bg-violet-50 text-violet-800 border-violet-300',
  referred_to_court: 'bg-red-50 text-red-800 border-red-300',
  paid_compounded: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  cancelled_after_hearing: 'bg-slate-100 text-slate-600 border-slate-300',
};

const DISPUTE_STATUS_STYLE = {
  submitted: 'bg-amber-50 text-amber-900 border-amber-300',
  under_review: 'bg-sky-50 text-sky-800 border-sky-300',
  hearing_scheduled: 'bg-violet-50 text-violet-800 border-violet-300',
  upheld_cancelled: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  rejected: 'bg-red-50 text-red-800 border-red-300',
};

const SOURCE_TYPES = [
  { value: 'anpr_cctv', label: 'ANPR / CCTV Camera' },
  { value: 'red_light_cam', label: 'Red-Light Violation Camera' },
  { value: 'speed_cam', label: 'Speed Enforcement Camera' },
  { value: 'helmet_ai', label: 'Helmet Detection AI' },
  { value: 'auto_distance_monitor', label: 'Auto Distance Monitor (>10 km)' },
  { value: 'field_officer', label: 'Field Officer Capture' },
];

const DISPUTE_REASON_LABELS = {
  wrong_plate: 'Wrong Plate (ANPR Mismatch)',
  insufficient_evidence: 'Insufficient / Unclear Evidence',
  different_driver: 'Different Driver (Sec. 133)',
  no_notice: 'No Proper Notice Served',
  incorrect_penalty: 'Incorrect Penalty / Section',
  duplicate_error: 'Duplicate / Portal Error',
  other: 'Other Objection',
};

function ChallanPill({ status }) {
  const cls = CHALLAN_STATUS_STYLE[status] || 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap ${cls}`}>
      {humanizeLabel(status)}
    </span>
  );
}

function DisputePill({ status }) {
  const cls = DISPUTE_STATUS_STYLE[status] || 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-bold whitespace-nowrap ${cls}`}>
      {humanizeLabel(status)}
    </span>
  );
}

function parseJsonArray(val) {
  if (Array.isArray(val)) return val;
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function parseJsonObj(val) {
  if (val && typeof val === 'object' && !Array.isArray(val)) return val;
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

export default function PoliceChallansPage() {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState('pending');
  const [challans, setChallans] = useState([]);
  const [sections, setSections] = useState([]);
  const [loading, setLoading] = useState(true);

  const [statusFilter, setStatusFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [sectionFilter, setSectionFilter] = useState('all');
  const [search, setSearch] = useState('');

  // Verification modal state
  const [selected, setSelected] = useState(null);
  const [evidenceUrl, setEvidenceUrl] = useState('');
  const [evidenceIsImage, setEvidenceIsImage] = useState(true);
  const [integrityResult, setIntegrityResult] = useState(null);
  const [verifyingHash, setVerifyingHash] = useState(false);

  const [reviewForm, setReviewForm] = useState({
    mv_section: '',
    fine_amount: '',
    owner_name: '',
    driver_liability_note: '',
    notice_channel: 'SMS + Portal + Registered Post',
    reason: '',
    legal_authority_confirmed: false,
  });
  const [reviewBusy, setReviewBusy] = useState(false);

  // Court referral modal
  const [courtNotes, setCourtNotes] = useState('');
  const [courtBusy, setCourtBusy] = useState(false);
  const [showCourtBox, setShowCourtBox] = useState(false);

  // Dispute decision modal
  const [disputeTarget, setDisputeTarget] = useState(null);
  const [disputeDecision, setDisputeDecision] = useState({
    status: 'under_review',
    hearing_date: '',
    authority_remarks: '',
  });
  const [disputeBusy, setDisputeBusy] = useState(false);

  // Capture suspected detection form
  const [captureForm, setCaptureForm] = useState({
    source_type: 'anpr_cctv',
    device_id: 'SMG-CAM-GANDHI-01',
    location: 'Gopi Circle, Shivamogga',
    incident_at: new Date().toISOString().slice(0, 16),
    vehicle_reg_number: '',
    owner_name: '',
    driver_liability_note: 'Verify actual driver under MV Act Sec. 133 before attributing personal liability.',
    mv_section: '119',
    statutory_fine_amount: '',
    ai_confidence: '0.82',
    ai_flags: '',
  });
  const [captureFile, setCaptureFile] = useState(null);
  const [captureBusy, setCaptureBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQuery({
        status: statusFilter,
        source_type: sourceFilter,
        mv_section: sectionFilter,
        search: search.trim(),
      });
      const [cRes, legalRes] = await Promise.all([
        api.get(`/api/police/challans${qs}`),
        api.get('/api/challans/legal-framework').catch(() => null),
      ]);
      const list = Array.isArray(cRes) ? cRes : cRes?.challans || cRes?.items || [];
      setChallans(list);
      const secList = legalRes?.mv_act_sections || legalRes?.sections || [];
      setSections(secList);
      if (secList.length > 0 && !captureForm.statutory_fine_amount) {
        const match = secList.find((s) => s.code === captureForm.mv_section) || secList[0];
        setCaptureForm((prev) => ({
          ...prev,
          mv_section: match.code,
          statutory_fine_amount: String(match.default_fine ?? 500),
        }));
      }
    } catch (err) {
      toast.error(err.message || 'Failed to load e-Challan queue');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, sourceFilter, sectionFilter, search, toast]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const t = setTimeout(loadData, 150);
    return () => clearTimeout(t);
  }, [loadData]);

  useLiveEvents((evt) => {
    if (evt?.type && /challan|dispute|violation/i.test(evt.type)) {
      loadData();
    }
  }, true);

  // Clean up object URLs on unmount/change
  useEffect(() => {
    return () => {
      if (evidenceUrl) URL.revokeObjectURL(evidenceUrl);
    };
  }, [evidenceUrl]);

  const openReviewModal = async (challan) => {
    setSelected(challan);
    setIntegrityResult(null);
    setShowCourtBox(false);
    setCourtNotes('');
    if (evidenceUrl) {
      URL.revokeObjectURL(evidenceUrl);
      setEvidenceUrl('');
    }
    setReviewForm({
      mv_section: challan.mv_section || '177',
      fine_amount: String(challan.statutory_fine_amount ?? challan.fine_amount ?? 500),
      owner_name: challan.owner_name || '',
      driver_liability_note:
        challan.driver_liability_note ||
        'Confirm actual driver under MV Act Sec. 133 — do not blindly assume registered owner was driving.',
      notice_channel: challan.notice_channel || 'SMS + Portal + Registered Post',
      reason: '',
      legal_authority_confirmed: false,
    });
    if (challan.evidence_filename || challan.evidence_url) {
      try {
        const isImg = /\.(png|jpe?g|webp|gif)$/i.test(challan.evidence_filename || '') ||
          String(challan.evidence_mime || '').startsWith('image/');
        setEvidenceIsImage(isImg);
        const blobUrl = await api.fetchBlobUrl(`/api/challans/${challan.id}/evidence`);
        setEvidenceUrl(blobUrl);
      } catch {
        setEvidenceUrl('');
      }
    }
  };

  const handleSectionSelect = (code) => {
    const found = sections.find((s) => s.code === code);
    setReviewForm((prev) => ({
      ...prev,
      mv_section: code,
      fine_amount: found ? String(found.default_fine ?? prev.fine_amount) : prev.fine_amount,
    }));
  };

  const handleVerifyIntegrity = async (challanId) => {
    setVerifyingHash(true);
    try {
      const res = await api.post(`/api/challans/${challanId}/verify-integrity`, {});
      setIntegrityResult(res);
      if (res?.integrity_ok) {
        toast.success('SHA-256 hash matches stored evidence record.');
      } else {
        toast.error('WARNING: Evidence hash mismatch detected!');
      }
    } catch (err) {
      toast.error(err.message || 'Could not verify evidence SHA-256 hash');
    } finally {
      setVerifyingHash(false);
    }
  };

  const handleReviewDecision = async (decision) => {
    if (!selected) return;
    if (decision === 'issue' && !reviewForm.legal_authority_confirmed) {
      toast.warning('Confirm officer authority, evidence & legal section before issuing.');
      return;
    }
    if (decision === 'reject' && !reviewForm.reason.trim()) {
      toast.warning('A documented reason is required to reject a detection.');
      return;
    }
    setReviewBusy(true);
    try {
      await api.post(`/api/police/challans/${selected.id}/review`, {
        decision,
        reason: reviewForm.reason.trim() || (decision === 'issue' ? 'Evidence verified by authorised officer.' : ''),
        mv_section: reviewForm.mv_section,
        fine_amount: Number(reviewForm.fine_amount || 0),
        owner_name: reviewForm.owner_name.trim(),
        driver_liability_note: reviewForm.driver_liability_note.trim(),
        notice_channel: reviewForm.notice_channel,
        legal_authority_confirmed: reviewForm.legal_authority_confirmed,
      });
      toast.success(
        decision === 'issue'
          ? `e-Challan ${selected.challan_number} verified & notice served.`
          : `Detection ${selected.challan_number} rejected and logged.`
      );
      setSelected(null);
      await loadData();
    } catch (err) {
      toast.error(err.message || 'Failed to submit officer decision');
    } finally {
      setReviewBusy(false);
    }
  };

  const handleReferCourt = async () => {
    if (!selected) return;
    setCourtBusy(true);
    try {
      await api.post(`/api/police/challans/${selected.id}/refer-court`, {
        court_notes: courtNotes.trim() || 'Referred to jurisdictional Magistrate Court for adjudication.',
        notes: courtNotes.trim() || 'Referred to jurisdictional Magistrate Court for adjudication.',
      });
      toast.success(`Challan ${selected.challan_number} referred to court.`);
      setShowCourtBox(false);
      setSelected(null);
      await loadData();
    } catch (err) {
      toast.error(err.message || 'Court referral failed');
    } finally {
      setCourtBusy(false);
    }
  };

  const handleDownloadPdf = async (challan) => {
    try {
      await api.download(
        `/api/challans/${challan.id}/notice.pdf`,
        `${challan.challan_number || `challan-${challan.id}`}-notice.pdf`
      );
      toast.success('e-Challan notice PDF downloaded.');
    } catch (err) {
      toast.error(err.message || 'Could not download notice PDF');
    }
  };

  const openDisputeModal = (dispute, challan) => {
    setDisputeTarget({ ...dispute, challan });
    setDisputeDecision({
      status: dispute.status === 'submitted' ? 'under_review' : dispute.status,
      hearing_date: dispute.hearing_date || '',
      authority_remarks: dispute.authority_remarks || '',
    });
  };

  const handleDisputeSave = async (e) => {
    e.preventDefault();
    if (!disputeTarget) return;
    setDisputeBusy(true);
    try {
      await api.patch(`/api/police/challan-disputes/${disputeTarget.id}`, {
        status: disputeDecision.status,
        hearing_date: disputeDecision.hearing_date || null,
        authority_remarks: disputeDecision.authority_remarks.trim(),
      });
      toast.success(
        disputeDecision.status === 'upheld_cancelled'
          ? 'Dispute upheld — challan marked cancelled after hearing.'
          : 'Dispute decision recorded.'
      );
      setDisputeTarget(null);
      await loadData();
    } catch (err) {
      toast.error(err.message || 'Failed to update dispute');
    } finally {
      setDisputeBusy(false);
    }
  };

  const handleCaptureSubmit = async (e) => {
    e.preventDefault();
    if (!captureForm.vehicle_reg_number.trim()) {
      toast.warning('Vehicle registration number is required.');
      return;
    }
    setCaptureBusy(true);
    try {
      const fd = new FormData();
      Object.entries(captureForm).forEach(([k, v]) => {
        if (v !== '' && v !== null && v !== undefined) {
          fd.append(k, String(v));
        }
      });
      if (captureFile) {
        fd.append('evidence_file', captureFile);
        fd.append('file', captureFile);
      }
      const created = await api.upload('/api/police/challans', fd);
      toast.success(
        `Detection ${created?.challan_number || ''} captured in Pending Officer Review queue (never auto-issued).`
      );
      setCaptureFile(null);
      setCaptureForm((prev) => ({
        ...prev,
        vehicle_reg_number: '',
        owner_name: '',
        ai_flags: '',
      }));
      setActiveTab('pending');
      await loadData();
    } catch (err) {
      toast.error(err.message || 'Failed to record suspected detection');
    } finally {
      setCaptureBusy(false);
    }
  };

  // KPI calculations
  const kpis = useMemo(() => {
    const pendingReview = challans.filter(
      (c) => c.status === 'pending_officer_review' || c.status === 'detected'
    ).length;
    const issued = challans.filter((c) => c.status === 'issued').length;
    const contested = challans.filter(
      (c) => c.status === 'contested' || c.status === 'under_hearing'
    ).length;
    const court = challans.filter((c) => c.status === 'referred_to_court').length;
    const compoundedAmount = challans
      .filter((c) => c.status === 'paid_compounded')
      .reduce((sum, c) => sum + Number(c.statutory_fine_amount ?? c.fine_amount ?? 0), 0);
    return { pendingReview, issued, contested, court, compoundedAmount };
  }, [challans]);

  const pendingList = useMemo(
    () => challans.filter((c) => c.status === 'pending_officer_review' || c.status === 'detected'),
    [challans]
  );

  const disputesList = useMemo(() => {
    const rows = [];
    challans.forEach((c) => {
      const ds = c.disputes || [];
      ds.forEach((d) => rows.push({ ...d, challan: c }));
    });
    return rows.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  }, [challans]);

  const displayList = activeTab === 'pending' ? pendingList : challans;
  const selectedBsa = selected ? parseJsonObj(selected.bsa_sec63_metadata_json || selected.bsa_sec63_metadata) : {};
  const selectedFlags = selected ? parseJsonArray(selected.ai_flags_json || selected.ai_flags) : [];

  return (
    <Layout title="e-Challan Review Queue">
      <div className="space-y-6">
        {/* Hero Strip */}
        <div className="hero-mesh-3d relative overflow-hidden rounded-2xl p-5 sm:p-6 text-white shadow-elevated">
          <div className="relative z-10 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-400/20 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-amber-200 border border-amber-300/25">
                  <ShieldCheck className="h-3.5 w-3.5" /> Human-Supervised Enforcement
                </span>
                <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-semibold text-slate-200 border border-white/10">
                  MV Act Sec. 136A • BSA 2023 Sec. 63
                </span>
              </div>
              <h1 className="mt-2 text-2xl sm:text-3xl font-extrabold tracking-tight">
                e-Challan Verification &amp; Dispute Queue
              </h1>
              <p className="mt-1 text-sm text-slate-300">
                No automated detection becomes a statutory notice until an authorised officer verifies the SHA-256 evidence hash, legal section, and driver liability.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={loadData}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white backdrop-blur-sm hover:bg-white/20"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Refresh
              </button>
              <Link to="/police/challan-compliance" className="btn-amber text-xs py-2 px-3.5">
                <Scale className="h-3.5 w-3.5" /> Legal &amp; Audit
              </Link>
              <Link
                to="/challans"
                target="_blank"
                className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-navy-900 shadow-sm hover:bg-slate-100"
              >
                Citizen Portal <ExternalLink className="h-3 w-3" />
              </Link>
            </div>
          </div>
        </div>

        {/* KPI Strip */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <StatCard
            label="Pending Review"
            value={kpis.pendingReview}
            sublabel="Awaiting officer sign-off"
            icon={Clock}
            tone="amber"
            onClick={() => setActiveTab('pending')}
          />
          <StatCard
            label="Issued Notices"
            value={kpis.issued}
            sublabel="Verified & served"
            icon={FileText}
            tone="sky"
            onClick={() => { setActiveTab('all'); setStatusFilter('issued'); }}
          />
          <StatCard
            label="Contested Disputes"
            value={kpis.contested}
            sublabel={`${disputesList.length} total objections`}
            icon={ShieldAlert}
            tone="red"
            onClick={() => setActiveTab('disputes')}
          />
          <StatCard
            label="Court Referrals"
            value={kpis.court}
            sublabel="Magistrate adjudication"
            icon={Gavel}
            tone="navy"
            onClick={() => { setActiveTab('all'); setStatusFilter('referred_to_court'); }}
          />
          <StatCard
            label="Compounded ₹"
            value={formatINR(kpis.compoundedAmount)}
            sublabel="Simulated demo collection"
            icon={CheckCircle2}
            tone="emerald"
          />
        </div>

        {/* Tabs */}
        <div className="civic-card-3d p-1.5 inline-flex flex-wrap gap-1.5">
          {[
            { id: 'pending', label: `Pending Review Queue (${pendingList.length})`, icon: Eye },
            { id: 'all', label: `All Challans (${challans.length})`, icon: FileText },
            { id: 'disputes', label: `Citizen Disputes (${disputesList.length})`, icon: Scale },
            { id: 'capture', label: 'Capture Suspected Detection', icon: Camera },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
                  active
                    ? 'bg-gradient-to-b from-navy-800 to-navy-900 text-white shadow-[0_3px_0_0_#071828,0_6px_14px_rgba(15,41,66,0.28)] -translate-y-px'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Pending / All Challans Tabs */}
        {(activeTab === 'pending' || activeTab === 'all') && (
          <div className="space-y-4">
            {activeTab === 'all' && (
              <div className="civic-card-3d p-4 grid grid-cols-1 gap-3 md:grid-cols-4">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Challan no., plate, location…"
                    className="input-field pl-10"
                  />
                </div>
                <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="input-field">
                  <option value="all">All Statuses</option>
                  {Object.keys(CHALLAN_STATUS_STYLE).map((st) => (
                    <option key={st} value={st}>{humanizeLabel(st)}</option>
                  ))}
                </select>
                <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)} className="input-field">
                  <option value="all">All Sources</option>
                  {SOURCE_TYPES.map((s) => (
                    <option key={s.value} value={s.value}>{s.label}</option>
                  ))}
                </select>
                <select value={sectionFilter} onChange={(e) => setSectionFilter(e.target.value)} className="input-field">
                  <option value="all">All MV Act Sections</option>
                  {sections.map((s) => (
                    <option key={s.code} value={s.code}>Sec. {s.code} — {s.title}</option>
                  ))}
                </select>
              </div>
            )}

            {loading ? (
              <div className="civic-card-3d p-6"><LoadingSpinner label="Loading e-Challan records…" /></div>
            ) : displayList.length === 0 ? (
              <div className="civic-card-3d p-6">
                <EmptyState
                  icon={ShieldCheck}
                  title={activeTab === 'pending' ? 'Review queue is clear' : 'No challans match your filters'}
                  description={
                    activeTab === 'pending'
                      ? 'All suspected detections have been reviewed by an officer.'
                      : 'Try resetting status or source filters.'
                  }
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4">
                {displayList.map((c) => {
                  const flags = parseJsonArray(c.ai_flags_json || c.ai_flags);
                  const lowConf = c.ai_confidence != null && Number(c.ai_confidence) < 0.85;
                  return (
                    <Tilt3DCard
                      key={c.id}
                      maxTilt={2}
                      className={`civic-card-3d p-4 sm:p-5 ${
                        c.status === 'pending_officer_review'
                          ? 'border-l-4 border-l-amber-500'
                          : c.status === 'contested'
                          ? 'border-l-4 border-l-orange-500'
                          : ''
                      }`}
                    >
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-extrabold text-navy-900 bg-navy-50 px-2 py-0.5 rounded border border-navy-100">
                              {c.challan_number}
                            </span>
                            <span className="plate-3d rounded px-2 py-0.5 font-mono text-xs font-extrabold">
                              {c.vehicle_reg_number}
                            </span>
                            <ChallanPill status={c.status} />
                            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700">
                              Sec. {c.mv_section}
                            </span>
                            {lowConf && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-red-100 border border-red-200 px-2 py-0.5 text-[10px] font-bold text-red-700">
                                <AlertTriangle className="h-3 w-3" /> Low AI Conf ({Math.round(Number(c.ai_confidence) * 100)}%)
                              </span>
                            )}
                          </div>
                          <div className="text-sm font-bold text-slate-900">{c.offence_title}</div>
                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                            <span>Source: <strong className="text-slate-700">{humanizeLabel(c.source_type)}</strong></span>
                            <span>Location: <strong className="text-slate-700">{c.location}</strong></span>
                            <span>{formatDateTime(c.incident_at || c.created_at)}</span>
                            {c.evidence_sha256 && (
                              <span className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-700">
                                <Hash className="h-3 w-3" /> {String(c.evidence_sha256).slice(0, 12)}…
                              </span>
                            )}
                          </div>
                          {flags.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {flags.map((fl, i) => (
                                <span key={i} className="rounded bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
                                  ⚠ {typeof fl === 'string' ? fl : fl?.label || JSON.stringify(fl)}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <div className="text-right mr-2">
                            <div className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">Penalty</div>
                            <div className="text-lg font-extrabold text-navy-900 tabular-nums">
                              {formatINR(c.statutory_fine_amount ?? c.fine_amount ?? 0)}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => openReviewModal(c)}
                            className={c.status === 'pending_officer_review' ? 'btn-amber text-xs py-2' : 'btn-primary text-xs py-2'}
                          >
                            <Eye className="h-3.5 w-3.5" />
                            {c.status === 'pending_officer_review' ? 'Verify Evidence' : 'Inspect'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadPdf(c)}
                            className="btn-secondary text-xs py-2 px-2.5"
                            title="Download Notice PDF"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </Tilt3DCard>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Citizen Disputes Tab */}
        {activeTab === 'disputes' && (
          <div className="space-y-3">
            {disputesList.length === 0 ? (
              <div className="civic-card-3d p-6">
                <EmptyState icon={Scale} title="No citizen disputes filed" description="Objections submitted via the public e-Challan portal appear here." />
              </div>
            ) : (
              disputesList.map((d) => (
                <div key={d.id} className="civic-card-3d p-5 space-y-3">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-extrabold text-navy-900 bg-navy-50 px-2 py-0.5 rounded">
                          {d.dispute_ref}
                        </span>
                        <DisputePill status={d.status} />
                        <span className="rounded-full bg-orange-50 border border-orange-200 px-2.5 py-0.5 text-[11px] font-semibold text-orange-800">
                          {DISPUTE_REASON_LABELS[d.reason_type] || humanizeLabel(d.reason_type)}
                        </span>
                        <span className="font-mono text-xs text-slate-600">
                          {d.challan?.challan_number} • {d.challan?.vehicle_reg_number}
                        </span>
                      </div>
                      <p className="text-sm text-slate-800">{d.statement}</p>
                      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
                        <span>By: <strong className="text-slate-700">{d.reporter_name || 'Citizen'}</strong></span>
                        <span>Filed: {formatDateTime(d.created_at)}</span>
                        {d.hearing_date && (
                          <span className="font-semibold text-violet-700">Hearing: {formatDate(d.hearing_date)}</span>
                        )}
                      </div>
                      {d.authority_remarks && (
                        <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-700">
                          <strong>Authority Remarks:</strong> {d.authority_remarks}
                        </div>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openReviewModal(d.challan)}
                        className="btn-secondary text-xs py-2"
                      >
                        <Eye className="h-3.5 w-3.5" /> View Evidence
                      </button>
                      <button
                        type="button"
                        onClick={() => openDisputeModal(d, d.challan)}
                        className="btn-primary text-xs py-2"
                      >
                        <Gavel className="h-3.5 w-3.5" /> Adjudicate
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* Capture Suspected Detection Tab */}
        {activeTab === 'capture' && (
          <form onSubmit={handleCaptureSubmit} className="civic-card-3d p-6 space-y-5">
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 flex items-start gap-2.5 text-xs text-amber-950">
              <AlertTriangle className="h-4.5 w-4.5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <strong>Mandatory Legal Safeguard:</strong> Every detection captured here enters the queue as{' '}
                <code className="rounded bg-white px-1.5 py-0.5 font-mono font-bold">pending_officer_review</code>.
                It is <strong>NEVER auto-issued</strong> to citizens until an authorised officer verifies the evidence hash and statutory section.
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <label className="label-text">Detection Source *</label>
                <select
                  value={captureForm.source_type}
                  onChange={(e) => setCaptureForm({ ...captureForm, source_type: e.target.value })}
                  className="input-field"
                >
                  {SOURCE_TYPES.map((s) => (
                    <option key={s.value} value={s.value}>{s.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label-text">Device / Camera ID *</label>
                <input
                  required
                  value={captureForm.device_id}
                  onChange={(e) => setCaptureForm({ ...captureForm, device_id: e.target.value })}
                  className="input-field font-mono"
                />
              </div>
              <div>
                <label className="label-text">Vehicle Reg Number *</label>
                <input
                  required
                  placeholder="KA-14-A-4821"
                  value={captureForm.vehicle_reg_number}
                  onChange={(e) => setCaptureForm({ ...captureForm, vehicle_reg_number: e.target.value.toUpperCase() })}
                  className="input-field font-mono"
                />
              </div>
              <div>
                <label className="label-text">Incident Location *</label>
                <input
                  required
                  value={captureForm.location}
                  onChange={(e) => setCaptureForm({ ...captureForm, location: e.target.value })}
                  className="input-field"
                />
              </div>
              <div>
                <label className="label-text">Incident Date &amp; Time</label>
                <input
                  type="datetime-local"
                  value={captureForm.incident_at}
                  onChange={(e) => setCaptureForm({ ...captureForm, incident_at: e.target.value })}
                  className="input-field"
                />
              </div>
              <div>
                <label className="label-text">MV Act 1988 Section *</label>
                <select
                  value={captureForm.mv_section}
                  onChange={(e) => {
                    const sec = sections.find((s) => s.code === e.target.value);
                    setCaptureForm({
                      ...captureForm,
                      mv_section: e.target.value,
                      statutory_fine_amount: sec ? String(sec.default_fine ?? 500) : captureForm.statutory_fine_amount,
                    });
                  }}
                  className="input-field"
                >
                  {sections.map((s) => (
                    <option key={s.code} value={s.code}>
                      Sec. {s.code} — {s.title} ({formatINR(s.default_fine)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label-text">Proposed Fine (₹)</label>
                <input
                  type="number"
                  min="0"
                  value={captureForm.statutory_fine_amount}
                  onChange={(e) => setCaptureForm({ ...captureForm, statutory_fine_amount: e.target.value })}
                  className="input-field"
                />
              </div>
              <div>
                <label className="label-text">AI Confidence (0–1)</label>
                <input
                  type="number"
                  min="0"
                  max="1"
                  step="0.01"
                  value={captureForm.ai_confidence}
                  onChange={(e) => setCaptureForm({ ...captureForm, ai_confidence: e.target.value })}
                  className="input-field"
                />
              </div>
              <div>
                <label className="label-text">Owner Name (optional)</label>
                <input
                  value={captureForm.owner_name}
                  onChange={(e) => setCaptureForm({ ...captureForm, owner_name: e.target.value })}
                  placeholder="Registered owner if known"
                  className="input-field"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="label-text">AI Flags / Notes (comma-separated)</label>
                <input
                  value={captureForm.ai_flags}
                  onChange={(e) => setCaptureForm({ ...captureForm, ai_flags: e.target.value })}
                  placeholder="e.g. Low-light glare, Partial plate ambiguity"
                  className="input-field"
                />
              </div>
              <div>
                <label className="label-text">Evidence Upload (Image / PDF)</label>
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:border-navy-500">
                  <Upload className="h-4 w-4 text-navy-800 shrink-0" />
                  <span className="truncate">{captureFile ? captureFile.name : 'Choose evidence file (SHA-256 hashed)'}</span>
                  <input
                    type="file"
                    accept="image/*,.pdf"
                    onChange={(e) => setCaptureFile(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <div>
              <label className="label-text">Driver vs. Owner Liability Note (MV Act Sec. 133)</label>
              <input
                value={captureForm.driver_liability_note}
                onChange={(e) => setCaptureForm({ ...captureForm, driver_liability_note: e.target.value })}
                className="input-field"
              />
            </div>

            <div className="flex justify-end">
              <button type="submit" disabled={captureBusy} className="btn-primary">
                <Camera className="h-4 w-4" />
                {captureBusy ? 'Uploading & Hashing…' : 'Capture for Officer Review'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Human-Supervised Verification Modal */}
      <Modal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={selected ? `Verify Detection ${selected.challan_number}` : 'Verify e-Challan'}
        subtitle={selected ? `${selected.vehicle_reg_number} • ${humanizeLabel(selected.source_type)} • ${selected.device_id}` : ''}
        size="xl"
      >
        {selected && (
          <div className="space-y-5">
            {/* Status & AI Warnings */}
            <div className="flex flex-wrap items-center gap-2">
              <ChallanPill status={selected.status} />
              <span className="rounded-full bg-navy-50 border border-navy-200 px-2.5 py-0.5 text-[11px] font-bold text-navy-900">
                Sec. {selected.mv_section} • {selected.offence_title}
              </span>
              {selected.ai_confidence != null && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    Number(selected.ai_confidence) < 0.85
                      ? 'bg-red-100 text-red-800 border border-red-200'
                      : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  }`}
                >
                  AI Confidence: {Math.round(Number(selected.ai_confidence) * 100)}%
                </span>
              )}
            </div>

            {selectedFlags.length > 0 && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-1">
                <div className="font-extrabold flex items-center gap-1.5 text-amber-900">
                  <AlertTriangle className="h-4 w-4 text-amber-600" /> AI Detection Flags &amp; Plate Uncertainty Warning
                </div>
                <ul className="list-disc pl-5 space-y-0.5">
                  {selectedFlags.map((fl, i) => (
                    <li key={i}>{typeof fl === 'string' ? fl : fl?.label || JSON.stringify(fl)}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Evidence & SHA-256 Integrity */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 bg-slate-900/95 p-3 flex flex-col items-center justify-center min-h-[220px]">
                {evidenceUrl && evidenceIsImage ? (
                  <img
                    src={evidenceUrl}
                    alt={`Evidence for ${selected.challan_number}`}
                    className="max-h-60 w-auto rounded-xl object-contain border border-white/15"
                  />
                ) : evidenceUrl ? (
                  <a href={evidenceUrl} target="_blank" rel="noreferrer" className="btn-secondary text-xs">
                    <Download className="h-4 w-4" /> Open Evidence PDF
                  </a>
                ) : (
                  <p className="text-xs text-slate-400">No evidence preview available.</p>
                )}
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
                    <Lock className="h-3.5 w-3.5 text-navy-800" /> BSA 2023 Sec. 63 Record
                  </div>
                  <button
                    type="button"
                    disabled={verifyingHash}
                    onClick={() => handleVerifyIntegrity(selected.id)}
                    className="btn-emerald py-1.5 px-3 text-[11px]"
                  >
                    <Hash className="h-3 w-3" />
                    {verifyingHash ? 'Verifying…' : 'Verify SHA-256 Hash Now'}
                  </button>
                </div>

                <div>
                  <span className="text-slate-500 block">Stored SHA-256 Digest</span>
                  <code className="block mt-0.5 break-all rounded bg-white border border-slate-200 p-2 font-mono text-[10px] text-slate-800">
                    {selected.evidence_sha256 || 'Not hashed'}
                  </code>
                </div>

                {integrityResult && (
                  <div
                    className={`rounded-xl border p-3 text-[11px] font-semibold ${
                      integrityResult.integrity_ok
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                        : 'border-red-300 bg-red-50 text-red-900'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-extrabold">
                      {integrityResult.integrity_ok ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      ) : (
                        <XCircle className="h-4 w-4 text-red-600" />
                      )}
                      {integrityResult.integrity_ok
                        ? 'INTEGRITY VERIFIED — Hash Matches Disk Bytes'
                        : 'INTEGRITY FAILED — Digest Mismatch'}
                    </div>
                    <div className="mt-1 font-mono text-[10px] break-all opacity-90">
                      Recomputed: {integrityResult.computed_sha256}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-200">
                  <div>
                    <span className="text-slate-500 block">Device</span>
                    <span className="font-mono font-semibold text-slate-800">{selectedBsa.device_id || selected.device_id || '—'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Custodian</span>
                    <span className="font-semibold text-slate-800">{selectedBsa.custodian || 'Shivamogga Traffic IT Cell'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Capture Method</span>
                    <span className="font-semibold text-slate-800">{selectedBsa.capture_method || humanizeLabel(selected.source_type)}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Captured At</span>
                    <span className="font-semibold text-slate-800">{formatDateTime(selected.incident_at || selected.created_at)}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Officer Verification Form */}
            <div className="rounded-2xl border-2 border-navy-100 bg-navy-50/40 p-4 space-y-4">
              <div className="rounded-xl bg-white border border-sky-200 px-3.5 py-2.5 text-xs text-sky-900">
                <strong>MV Act Sec. 133 Liability Reminder:</strong> Never blindly assume the registered owner was driving. Verify or record who had control of the vehicle.
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="label-text">MV Act 1988 Section</label>
                  <select
                    value={reviewForm.mv_section}
                    onChange={(e) => handleSectionSelect(e.target.value)}
                    className="input-field"
                  >
                    {sections.map((s) => (
                      <option key={s.code} value={s.code}>
                        Sec. {s.code} — {s.title} ({formatINR(s.default_fine)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label-text">Statutory Fine Amount (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={reviewForm.fine_amount}
                    onChange={(e) => setReviewForm({ ...reviewForm, fine_amount: e.target.value })}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="label-text">Registered Owner Name</label>
                  <input
                    value={reviewForm.owner_name}
                    onChange={(e) => setReviewForm({ ...reviewForm, owner_name: e.target.value })}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="label-text">Notice Service Channel</label>
                  <input
                    value={reviewForm.notice_channel}
                    onChange={(e) => setReviewForm({ ...reviewForm, notice_channel: e.target.value })}
                    className="input-field"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="label-text">Driver vs. Owner Liability Note</label>
                  <input
                    value={reviewForm.driver_liability_note}
                    onChange={(e) => setReviewForm({ ...reviewForm, driver_liability_note: e.target.value })}
                    className="input-field"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="label-text">Officer Verification / Rejection Reason</label>
                  <textarea
                    rows={2}
                    value={reviewForm.reason}
                    onChange={(e) => setReviewForm({ ...reviewForm, reason: e.target.value })}
                    placeholder="Required for rejection (e.g., wrong ANPR plate, blurry evidence, duplicate). Optional remarks for issuance."
                    className="input-field"
                  />
                </div>
              </div>

              {selected.status === 'pending_officer_review' || selected.status === 'detected' ? (
                <>
                  <label className="flex items-start gap-2.5 rounded-xl border border-navy-200 bg-white p-3 cursor-pointer text-xs font-semibold text-navy-950">
                    <input
                      type="checkbox"
                      checked={reviewForm.legal_authority_confirmed}
                      onChange={(e) =>
                        setReviewForm({ ...reviewForm, legal_authority_confirmed: e.target.checked })
                      }
                      className="mt-0.5 rounded border-slate-300 text-navy-900 focus:ring-navy-600"
                    />
                    <span>
                      I confirm I am an authorised officer verifying evidence, legal section &amp; jurisdiction before issuing an official notice.
                    </span>
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={reviewBusy || !reviewForm.legal_authority_confirmed}
                      onClick={() => handleReviewDecision('issue')}
                      className="btn-emerald text-xs"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Verify &amp; Issue Official Notice
                    </button>
                    <button
                      type="button"
                      disabled={reviewBusy}
                      onClick={() => handleReviewDecision('reject')}
                      className="btn-danger text-xs"
                    >
                      <XCircle className="h-4 w-4" />
                      Reject Detection
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadPdf(selected)}
                      className="btn-secondary text-xs ml-auto"
                    >
                      <Download className="h-3.5 w-3.5" /> Notice PDF
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleDownloadPdf(selected)}
                    className="btn-primary text-xs"
                  >
                    <Download className="h-4 w-4" /> Download Notice PDF
                  </button>
                  {selected.status !== 'referred_to_court' && selected.status !== 'cancelled_after_hearing' && (
                    <button
                      type="button"
                      onClick={() => setShowCourtBox((v) => !v)}
                      className="btn-secondary text-xs text-red-700 border-red-200 hover:bg-red-50"
                    >
                      <Gavel className="h-4 w-4" /> Refer to Court
                    </button>
                  )}
                </div>
              )}

              {showCourtBox && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 space-y-2">
                  <label className="label-text text-red-900">Magistrate Court Referral Notes</label>
                  <textarea
                    rows={2}
                    value={courtNotes}
                    onChange={(e) => setCourtNotes(e.target.value)}
                    placeholder="Reason for court referral (e.g., non-compoundable offence, contested hearing)…"
                    className="input-field bg-white"
                  />
                  <button
                    type="button"
                    disabled={courtBusy}
                    onClick={handleReferCourt}
                    className="btn-danger text-xs"
                  >
                    Confirm Court Referral
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Dispute Adjudication Modal */}
      <Modal
        open={Boolean(disputeTarget)}
        onClose={() => setDisputeTarget(null)}
        title={disputeTarget ? `Adjudicate Dispute ${disputeTarget.dispute_ref}` : 'Adjudicate Dispute'}
        subtitle={disputeTarget ? `${disputeTarget.challan?.challan_number} • ${DISPUTE_REASON_LABELS[disputeTarget.reason_type] || humanizeLabel(disputeTarget.reason_type)}` : ''}
        size="md"
      >
        <form onSubmit={handleDisputeSave} className="space-y-4">
          {disputeTarget && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs text-slate-700">
              <strong className="block text-slate-900 mb-0.5">Citizen Statement</strong>
              {disputeTarget.statement}
            </div>
          )}
          <div>
            <label className="label-text">Decision / Status</label>
            <select
              value={disputeDecision.status}
              onChange={(e) => setDisputeDecision({ ...disputeDecision, status: e.target.value })}
              className="input-field"
            >
              <option value="under_review">Under Review</option>
              <option value="hearing_scheduled">Hearing Scheduled</option>
              <option value="upheld_cancelled">Upheld — Cancel Challan</option>
              <option value="rejected">Reject Objection</option>
            </select>
          </div>
          <div>
            <label className="label-text">Hearing Date (optional)</label>
            <input
              type="date"
              value={disputeDecision.hearing_date}
              onChange={(e) => setDisputeDecision({ ...disputeDecision, hearing_date: e.target.value })}
              className="input-field"
            />
          </div>
          <div>
            <label className="label-text">Authority Remarks *</label>
            <textarea
              required
              rows={3}
              value={disputeDecision.authority_remarks}
              onChange={(e) => setDisputeDecision({ ...disputeDecision, authority_remarks: e.target.value })}
              placeholder="Document review finding, hearing outcome, or cancellation order…"
              className="input-field"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setDisputeTarget(null)} className="btn-secondary">Cancel</button>
            <button type="submit" disabled={disputeBusy} className="btn-primary">
              Save Adjudication
            </button>
          </div>
        </form>
      </Modal>
    </Layout>
  );
}
