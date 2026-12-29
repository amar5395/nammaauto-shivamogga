import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Scale,
  ShieldAlert,
  Download,
  RefreshCw,
  CheckCircle2,
  Clock,
  Lock,
  ExternalLink,
  ArrowRight,
  ScrollText,
  BookOpen,
} from 'lucide-react';
import api from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useToast } from '../../lib/toast';
import { formatINR, formatDateTime, humanizeLabel } from '../../lib/format';
import Layout from '../../components/Layout';
import LoadingSpinner from '../../components/LoadingSpinner';
import Tilt3DCard from '../../components/Tilt3DCard';

const TEN_STAGES = [
  '1. Detection',
  '2. SHA-256 Hash',
  '3. Queue Entry',
  '4. Officer Review',
  '5. Legal Section',
  '6. Notice Served',
  '7. Dispute Window',
  '8. Hearing / Review',
  '9. Court / Compound',
  '10. Audit Archive',
];

const TEN_SAFEGUARDS = [
  { title: 'Zero Auto-Issuance', desc: 'Detections always enter pending_officer_review — software never issues fines autonomously.' },
  { title: 'Real SHA-256 Evidence Hashing', desc: 'Every image/PDF is hashed at capture and re-verified on demand against disk bytes.' },
  { title: 'Append-Only Chain of Custody', desc: 'Uploads, previews, hash checks, issuances, and disputes write immutable log entries.' },
  { title: 'Mandatory Authority Sign-Off', desc: 'Issuing officer must explicitly confirm statutory authority, section & jurisdiction.' },
  { title: 'Sec. 133 Liability Caution', desc: 'UI reminds officers not to blindly assume registered owner equals actual driver.' },
  { title: 'Low-Confidence ANPR Flags', desc: 'Ambiguous plates (<85% confidence) surface prominent red verification warnings.' },
  { title: 'Compoundable Offence Guard', desc: 'Non-compoundable offences (e.g., Sec. 184/185) block direct payment and route to court.' },
  { title: 'BSA 2023 Sec. 63 Metadata', desc: 'Captures device ID, timestamp, capture method, custodian & integrity digest.' },
  { title: 'Structured Dispute Rights', desc: '30-day objection window supporting 7 statutory reason types & hearing scheduling.' },
  { title: 'Privacy-Safe Public Lookup', desc: 'Public e-Challan portal masks owner details and hides unreviewed pending detections.' },
];

export default function ChallanCompliancePage() {
  const { role } = useAuth();
  const isAdmin = role === 'admin';
  const toast = useToast();

  const [compliance, setCompliance] = useState(null);
  const [legal, setLegal] = useState(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [savingKey, setSavingKey] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [compRes, legRes] = await Promise.all([
        api.get('/api/police/challans/compliance'),
        api.get('/api/challans/legal-framework'),
      ]);
      setCompliance(compRes);
      setLegal(legRes);
    } catch (err) {
      toast.error(err.message || 'Failed to load legal & compliance dashboard');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleExportCsv = async () => {
    setExporting(true);
    try {
      await api.download(
        '/api/police/challans/export.csv',
        `nammaauto-echallans-compliance-${new Date().toISOString().slice(0, 10)}.csv`
      );
      toast.success('Compliance e-Challan CSV exported.');
    } catch (err) {
      toast.error(err.message || 'CSV export failed');
    } finally {
      setExporting(false);
    }
  };

  const handleUpdateClearance = async (item, nextStatus) => {
    setSavingKey(item.key);
    try {
      await api.patch(`/api/admin/challans/clearance/${item.key}`, {
        status: nextStatus,
        notes: item.notes || '',
      });
      toast.success(`Updated clearance status for "${item.title}".`);
      await loadData();
    } catch (err) {
      toast.error(err.message || 'Could not update legal clearance item');
    } finally {
      setSavingKey('');
    }
  };

  if (loading && !compliance) {
    return (
      <Layout title="Legal & Audit Compliance">
        <LoadingSpinner label="Loading e-Challan legal & audit compliance…" />
      </Layout>
    );
  }

  const funnel = compliance?.status_funnel || compliance?.funnel || compliance?.status_counts || {};
  const officers = compliance?.officer_activity || compliance?.officers || [];
  const evidenceLogs = compliance?.recent_evidence_logs || compliance?.evidence_logs || [];
  const clearanceItems = compliance?.legal_clearance_items || [];
  const sections = legal?.mv_act_sections || compliance?.mv_act_sections || [];
  const reconciliation = compliance?.payment_reconciliation || {};
  const sources = legal?.official_sources || legal?.sources || [
    { label: 'India Code — MV Act 1988', url: 'https://www.indiacode.nic.in' },
    { label: 'MoRTH — CMVR Rule 167 / G.S.R. 575(E)', url: 'https://morth.nic.in' },
    { label: 'Parivahan e-Challan Portal', url: 'https://echallan.parivahan.gov.in' },
    { label: 'Supreme Court of India', url: 'https://www.sci.gov.in' },
    { label: 'High Court of Karnataka', url: 'https://karnatakajudiciary.kar.nic.in' },
  ];

  const funnelStages = [
    { key: 'detected', label: 'Detected', color: 'bg-slate-100 text-slate-800 border-slate-300' },
    { key: 'pending_officer_review', label: 'Officer Review', color: 'bg-amber-50 text-amber-900 border-amber-300' },
    { key: 'issued', label: 'Issued', color: 'bg-sky-50 text-sky-900 border-sky-300' },
    { key: 'contested', label: 'Contested', color: 'bg-orange-50 text-orange-900 border-orange-300' },
    { key: 'referred_to_court', label: 'Court', color: 'bg-red-50 text-red-900 border-red-300' },
    { key: 'paid_compounded', label: 'Paid / Compounded', color: 'bg-emerald-50 text-emerald-900 border-emerald-300' },
    { key: 'cancelled_after_hearing', label: 'Cancelled', color: 'bg-slate-100 text-slate-600 border-slate-300' },
  ];

  return (
    <Layout title="Legal & Audit Compliance">
      <div className="space-y-6">
        {/* Header */}
        <div className="hero-mesh-3d relative overflow-hidden rounded-2xl p-5 sm:p-6 text-white shadow-elevated">
          <div className="relative z-10 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-auto-300 border border-white/10">
                <Scale className="h-3.5 w-3.5" /> Module 4 • Compliance &amp; Chain of Custody
              </span>
              <h1 className="mt-2 text-2xl sm:text-3xl font-extrabold tracking-tight">
                e-Challan Legal &amp; Administrative Dashboard
              </h1>
              <p className="mt-1 text-sm text-slate-300">
                Audit trail, MV Act 1988 statutory mapping, pre-launch legal clearances, and tamper-evident SHA-256 custody logs.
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
              <button
                type="button"
                disabled={exporting}
                onClick={handleExportCsv}
                className="btn-amber text-xs py-2 px-3.5"
              >
                <Download className="h-3.5 w-3.5" />
                {exporting ? 'Exporting…' : 'Export Compliance CSV'}
              </button>
              <Link
                to="/police/challans"
                className="inline-flex items-center gap-1.5 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-navy-900 shadow-sm hover:bg-slate-100"
              >
                Review Queue <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </div>
        </div>

        {/* Honest Authority Restriction Banner */}
        <div className="rounded-2xl border-2 border-red-200 bg-gradient-to-r from-red-50 via-amber-50/70 to-white p-4 sm:p-5 flex items-start gap-3 shadow-card">
          <div className="icon-cube-3d flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-100 border border-red-200 text-red-700">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div className="text-xs text-slate-800 space-y-1">
            <div className="text-sm font-extrabold text-red-950">
              Honest Authority Restriction Notice
            </div>
            <p>
              <strong>Software cannot independently exercise statutory police enforcement powers.</strong>{' '}
              This module demonstrates a legally defensible, human-supervised workflow prototype. Live statutory notices, compounding receipts, and court filings require formal authorisation from the Karnataka State Police / Transport Department under the Motor Vehicles Act, 1988.
            </p>
          </div>
        </div>

        {/* Status Funnel */}
        <div className="civic-card-3d p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">e-Challan Status Funnel &amp; Reconciliation</h2>
              <p className="text-xs text-slate-500">Live distribution across the officer-supervised lifecycle</p>
            </div>
            {(reconciliation.total_collected ?? compliance?.compounded_revenue) != null && (
              <span className="rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1 text-xs font-bold text-emerald-800">
                Simulated Compounded Total: {formatINR(reconciliation.total_collected ?? compliance?.compounded_revenue)}
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            {funnelStages.map((s) => {
              const entry = funnel[s.key];
              const cnt = typeof entry === 'object' && entry !== null ? Number(entry.count ?? 0) : Number(entry ?? 0);
              const amt = typeof entry === 'object' && entry !== null ? Number(entry.amount ?? 0) : null;
              return (
                <div key={s.key} className={`rounded-xl border p-3 text-center ${s.color}`}>
                  <div className="text-[10px] font-bold uppercase tracking-wider opacity-80">{s.label}</div>
                  <div className="mt-1 text-2xl font-extrabold tabular-nums">{cnt}</div>
                  {amt != null && amt > 0 && (
                    <div className="mt-0.5 text-[10px] font-semibold opacity-75">{formatINR(amt)}</div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* 10-Stage Legally Defensible Workflow */}
        <div className="civic-card-3d p-5 space-y-3">
          <h2 className="text-base font-bold text-slate-900">10-Stage Legally Defensible Workflow</h2>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {TEN_STAGES.map((stage, idx) => (
              <div
                key={stage}
                className="min-w-0 rounded-xl border border-navy-100 bg-gradient-to-b from-navy-50 to-white px-2.5 py-2.5 text-center text-[11px] font-bold text-navy-900 shadow-sm break-words"
              >
                <span className="block text-[9px] uppercase tracking-wider text-auto-600 mb-0.5">Step {idx + 1}</span>
                {stage.replace(/^\d+\.\s*/, '')}
              </div>
            ))}
          </div>
        </div>

        {/* 10 Recommended Engineering Safeguards */}
        <div className="space-y-3">
          <h2 className="text-base font-bold text-slate-900">10 Engineering &amp; Legal Safeguards Built-In</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {TEN_SAFEGUARDS.map((sg, i) => (
              <Tilt3DCard key={sg.title} maxTilt={3} className="civic-card-3d p-3.5 space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-navy-900">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-navy-900 text-[10px] text-white">
                    {i + 1}
                  </span>
                  {sg.title}
                </div>
                <p className="text-[11px] text-slate-600 leading-snug">{sg.desc}</p>
              </Tilt3DCard>
            ))}
          </div>
        </div>

        {/* 10-Point Pre-Launch Legal Clearance Checklist */}
        <div className="civic-card-3d overflow-hidden">
          <div className="border-b border-slate-100 px-5 py-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900">10-Point Pre-Launch Legal Clearance Checklist</h2>
              <p className="text-xs text-slate-500">
                {isAdmin
                  ? 'System Admins can record formal sign-off status below as approvals are obtained.'
                  : 'Read-only status view (System Admin role required to update clearance status).'}
              </p>
            </div>
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900">
              {clearanceItems.filter((c) => c.status === 'approved' || c.status === 'cleared').length} / {clearanceItems.length || 10} Approved
            </span>
          </div>
          <div className="divide-y divide-slate-100">
            {clearanceItems.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">No legal clearance items seeded yet.</div>
            ) : (
              clearanceItems.map((item) => {
                const isApproved = item.status === 'approved' || item.status === 'cleared';
                return (
                  <div key={item.key} className="flex flex-col gap-2 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between hover:bg-slate-50/70">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {isApproved ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                        ) : (
                          <Clock className="h-4 w-4 text-amber-600 shrink-0" />
                        )}
                        <span className="text-sm font-bold text-slate-900">{item.title}</span>
                        {item.category && (
                          <span className="rounded bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                            {item.category}
                          </span>
                        )}
                      </div>
                      {item.notes && <p className="mt-0.5 pl-6 text-xs text-slate-500">{item.notes}</p>}
                    </div>
                    <div className="flex items-center gap-2 shrink-0 pl-6 sm:pl-0">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold border ${
                          isApproved
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : item.status === 'in_review'
                            ? 'bg-sky-50 text-sky-800 border-sky-200'
                            : 'bg-amber-50 text-amber-900 border-amber-200'
                        }`}
                      >
                        {humanizeLabel(item.status)}
                      </span>
                      {isAdmin && (
                        <select
                          disabled={savingKey === item.key}
                          value={item.status}
                          onChange={(e) => handleUpdateClearance(item, e.target.value)}
                          className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-800"
                        >
                          <option value="pending_legal_approval">Pending Legal Approval</option>
                          <option value="in_review">In Review</option>
                          <option value="approved">Approved</option>
                        </select>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Officer Activity & Custody Log */}
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
          <div className="civic-card-3d overflow-hidden">
            <div className="border-b border-slate-100 px-5 py-4">
              <h2 className="text-sm font-bold text-slate-900">Officer Activity Summary</h2>
              <p className="text-xs text-slate-500">Reviews &amp; issuances by badge</p>
            </div>
            <div className="divide-y divide-slate-100">
              {officers.length === 0 ? (
                <div className="p-5 text-xs text-slate-500">No officer reviews recorded yet.</div>
              ) : (
                officers.map((off, idx) => (
                  <div key={off.officer_id || off.badge || idx} className="flex items-center justify-between px-5 py-3 text-xs">
                    <div>
                      <div className="font-bold text-slate-900">{off.officer_name || off.reviewed_by_name || 'Officer'}</div>
                      <div className="font-mono text-[11px] text-slate-500">{off.badge || off.reviewed_by_badge || '—'}</div>
                    </div>
                    <div className="text-right">
                      <div className="font-extrabold text-navy-900">{off.total_reviewed ?? off.count ?? 0} reviewed</div>
                      <div className="text-[11px] text-emerald-700">{off.issued_count ?? 0} issued</div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="civic-card-3d overflow-hidden xl:col-span-2">
            <div className="border-b border-slate-100 px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-navy-800" />
                <h2 className="text-sm font-bold text-slate-900">Tamper-Evident Evidence Chain-of-Custody Log</h2>
              </div>
              <span className="text-xs text-slate-500">Append-only</span>
            </div>
            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500 sticky top-0">
                  <tr>
                    <th className="px-4 py-2.5">Timestamp</th>
                    <th className="px-3 py-2.5">Action</th>
                    <th className="px-3 py-2.5">Actor</th>
                    <th className="px-3 py-2.5">SHA-256 Check</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {evidenceLogs.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-500">No evidence custody events logged yet.</td>
                    </tr>
                  ) : (
                    evidenceLogs.map((log, i) => (
                      <tr key={log.id || i} className="hover:bg-slate-50">
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                          {formatDateTime(log.created_at)}
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-navy-900">
                          {humanizeLabel(log.action)}
                          {log.challan_id ? ` (#${log.challan_id})` : ''}
                        </td>
                        <td className="px-3 py-2.5 text-slate-700">
                          {log.actor_name || 'System'} <span className="text-slate-400">({log.actor_role})</span>
                        </td>
                        <td className="px-3 py-2.5">
                          {log.integrity_ok === 1 || log.integrity_ok === true ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-bold">
                              <CheckCircle2 className="h-3.5 w-3.5" /> OK
                            </span>
                          ) : log.integrity_ok === 0 || log.integrity_ok === false ? (
                            <span className="text-red-700 font-bold">Mismatch</span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Statutory References */}
        <div className="civic-card-3d overflow-hidden">
          <div className="border-b border-slate-100 px-5 py-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BookOpen className="h-4.5 w-4.5 text-navy-800" />
              <div>
                <h2 className="text-base font-bold text-slate-900">MV Act 1988, CMVR Rule 167 &amp; BSA 2023 Reference</h2>
                <p className="text-xs text-slate-500">Highlighting Section 136A (Electronic Monitoring &amp; Enforcement of Road Safety)</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {sources.map((src) => (
                <a
                  key={src.url}
                  href={src.url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-navy-900 hover:bg-navy-50"
                >
                  {src.label} <ExternalLink className="h-3 w-3" />
                </a>
              ))}
            </div>
          </div>

          <div className="px-5 py-3 bg-navy-50/40 border-b border-slate-100 grid grid-cols-1 gap-3 md:grid-cols-2 text-xs text-slate-700">
            <div>
              <strong className="text-navy-900">CMVR Rule 167 / G.S.R. 575(E) (11 Aug 2021):</strong> Prescribes procedure for electronic monitoring &amp; enforcement including camera placement, signage, and tamper-resistant evidence records.
            </div>
            <div>
              <strong className="text-navy-900">Bharatiya Sakshya Adhiniyam 2023, Sec. 63:</strong> Governs admissibility of electronic records with device metadata, capture timestamp, custodian record &amp; cryptographic hash digest.
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-5 py-3">Section</th>
                  <th className="px-4 py-3">Offence Title</th>
                  <th className="px-4 py-3">Summary</th>
                  <th className="px-4 py-3 text-right">Default Fine</th>
                  <th className="px-4 py-3 text-center">Compoundable</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sections.map((sec) => {
                  const is136A = sec.code === '136A';
                  return (
                    <tr key={sec.code} className={is136A ? 'bg-amber-50/60 font-medium' : 'hover:bg-slate-50'}>
                      <td className="px-5 py-2.5 font-mono font-extrabold text-navy-900">
                        Sec. {sec.code}
                        {is136A && (
                          <span className="ml-1.5 rounded bg-amber-200 px-1.5 py-0.5 text-[9px] font-bold text-amber-950">KEY</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">{sec.title}</td>
                      <td className="px-4 py-2.5 text-slate-600 max-w-md">{sec.summary}</td>
                      <td className="px-4 py-2.5 text-right font-bold tabular-nums text-navy-900">
                        {sec.default_fine > 0 ? formatINR(sec.default_fine) : 'Court / Statutory'}
                      </td>
                      <td className="px-4 py-2.5 text-center">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            sec.is_compoundable
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-red-50 text-red-700 border border-red-200'
                          }`}
                        >
                          {sec.is_compoundable ? 'Yes' : 'No (Court)'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-500">
          <ScrollText className="h-4 w-4" />
          All challan creations, reviews, hash verifications, disputes, and clearances are immutably audited.
        </div>
      </div>
    </Layout>
  );
}
