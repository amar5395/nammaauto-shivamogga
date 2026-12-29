import React, { useEffect, useState } from 'react';
import {
  Search,
  Gavel,
  Scale,
  ShieldCheck,
  ShieldAlert,
  FileDown,
  Eye,
  Flag,
  CreditCard,
  Smartphone,
  Building2,
  Wallet,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Upload,
  Lock,
  Hash,
  Clock,
  Calendar,
  MapPin,
  Cpu,
  UserCheck,
  BookOpen,
  Loader2,
  XCircle,
} from 'lucide-react';
import Layout from '../../components/Layout';
import Tilt3DCard from '../../components/Tilt3DCard';
import StatusBadge from '../../components/StatusBadge';
import Modal from '../../components/Modal';
import EmptyState from '../../components/EmptyState';
import LoadingSpinner from '../../components/LoadingSpinner';
import { api, buildQuery } from '../../lib/api';
import { openRazorpayCheckout } from '../../lib/razorpay';
import { useAuth } from '../../lib/auth';
import { useToast } from '../../lib/toast';
import { formatINR, formatDate, formatDateTime, humanizeLabel } from '../../lib/format';

const DEMO_LOOKUPS = [
  { label: 'KA-14-D-9045 (Issued)', query: 'KA-14-D-9045' },
  { label: 'KA-14-B-2190 (Contested)', query: 'KA-14-B-2190' },
  { label: 'KA-14-C-7732 (Paid)', query: 'KA-14-C-7732' },
];

const DISPUTE_REASONS = [
  { value: 'wrong_plate', label: 'Wrong Vehicle Plate (ANPR Mismatch)' },
  { value: 'insufficient_evidence', label: 'Insufficient / Unclear Evidence' },
  { value: 'different_driver', label: 'Different Driver Was Driving (MV Act Sec. 133)' },
  { value: 'no_notice', label: 'No Proper Notice Served' },
  { value: 'incorrect_penalty', label: 'Incorrect Statutory Section / Penalty Amount' },
  { value: 'duplicate_error', label: 'Duplicate Challan / Portal Error' },
  { value: 'other', label: 'Other Valid Ground' },
];

const PAY_METHODS = [
  { id: 'upi', label: 'UPI', icon: Smartphone },
  { id: 'card', label: 'Card', icon: CreditCard },
  { id: 'netbanking', label: 'NetBank', icon: Building2 },
  { id: 'wallet', label: 'Wallet', icon: Wallet },
];

const DEFAULT_WORKFLOW_STAGES = [
  '1. Detection (CCTV / ANPR / Field)',
  '2. Evidence Freeze + SHA-256 Hash',
  '3. Mandatory Officer Verification',
  '4. Legal Section Check (MV Act)',
  '5. Statutory Notice & Proof Served',
  '6. Citizen Access & Evidence Preview',
  '7. 30-Day Dispute / Sec. 133 Right',
  '8. Hearing / Objection Review',
  '9. Compounding OR Court Referral',
  '10. Immutable Audit & Reconciliation',
];

const FALLBACK_SOURCES = [
  { title: 'India Code — Motor Vehicles Act, 1988', url: 'https://www.indiacode.nic.in/' },
  { title: 'MoRTH — Central Motor Vehicles Rules (Rule 167 / G.S.R. 575(E))', url: 'https://morth.nic.in/' },
  { title: 'Parivahan e-Challan Official Portal', url: 'https://echallan.parivahan.gov.in/' },
  { title: 'Supreme Court of India', url: 'https://www.sci.gov.in/' },
  { title: 'High Court of Karnataka', url: 'https://karnatakajudiciary.kar.nic.in/' },
];

export default function CitizenChallanPortal() {
  const { user } = useAuth();
  const toast = useToast();

  const [query, setQuery] = useState('KA-14-D-9045');
  const [searching, setSearching] = useState(false);
  const [challans, setChallans] = useState([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [searchError, setSearchError] = useState('');

  // Legal framework reference
  const [framework, setFramework] = useState(null);
  const [frameworkLoading, setFrameworkLoading] = useState(true);

  // Evidence preview & SHA-256 integrity modal
  const [evidenceTarget, setEvidenceTarget] = useState(null);
  const [verifyingHash, setVerifyingHash] = useState(false);
  const [integrityResult, setIntegrityResult] = useState(null);

  // Contest / Dispute modal
  const [disputeTarget, setDisputeTarget] = useState(null);
  const [disputeForm, setDisputeForm] = useState({
    reason_type: 'wrong_plate',
    statement: '',
    reporter_name: user?.full_name || '',
    reporter_phone: user?.phone || '',
    file: null,
  });
  const [submittingDispute, setSubmittingDispute] = useState(false);

  // Pay / Compound modal
  const [payTarget, setPayTarget] = useState(null);
  const [payMethod, setPayMethod] = useState('upi');
  const [paying, setPaying] = useState(false);
  const [paymentConfig, setPaymentConfig] = useState({ razorpay_enabled: false, mode: 'simulated_demo' });

  const runSearch = async (termOverride) => {
    const term = String(termOverride !== undefined ? termOverride : query).trim();
    if (!term) {
      toast.warning('Enter a vehicle registration number or challan number.');
      return;
    }
    setQuery(term);
    setSearching(true);
    setSearchError('');
    setHasSearched(true);
    try {
      const res = await api.get(`/api/challans/lookup${buildQuery({ q: term })}`);
      const list = Array.isArray(res) ? res : res?.challans || res?.items || [];
      setChallans(list);
    } catch (err) {
      setChallans([]);
      setSearchError(err?.message || 'Unable to check challan records right now.');
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    api
      .get('/api/challans/legal-framework')
      .then((res) => setFramework(res))
      .catch(() => {})
      .finally(() => setFrameworkLoading(false));
    api
      .get('/api/payments/config')
      .then((cfg) => {
        if (cfg && typeof cfg.razorpay_enabled === 'boolean') setPaymentConfig(cfg);
      })
      .catch(() => {});
    runSearch('KA-14-D-9045');
  }, []);

  const openEvidence = (ch) => {
    setEvidenceTarget(ch);
    setIntegrityResult(null);
  };

  const handleVerifyIntegrity = async (ch) => {
    if (!ch) return;
    setVerifyingHash(true);
    setIntegrityResult(null);
    try {
      const res = await api.post(`/api/challans/${ch.id}/verify-integrity`);
      setIntegrityResult(res);
      if (res?.integrity_ok) {
        toast.success('SHA-256 hash verified — evidence is untampered.');
      } else {
        toast.error('WARNING: SHA-256 digest mismatch detected!');
      }
    } catch (err) {
      toast.error(err?.message || 'Could not verify SHA-256 integrity.');
    } finally {
      setVerifyingHash(false);
    }
  };

  const handleDownloadPdf = async (ch) => {
    try {
      await api.download(`/api/challans/${ch.id}/notice.pdf`, `${ch.challan_number}_notice.pdf`);
      toast.success(`Downloaded ${ch.challan_number}_notice.pdf`);
    } catch (err) {
      toast.error(err?.message || 'Could not download notice PDF.');
    }
  };

  const openDispute = (ch) => {
    setDisputeTarget(ch);
    setDisputeForm({
      reason_type: 'wrong_plate',
      statement: '',
      reporter_name: user?.full_name || '',
      reporter_phone: user?.phone || '',
      file: null,
    });
  };

  const handleSubmitDispute = async (e) => {
    e.preventDefault();
    if (!disputeTarget) return;
    if (!disputeForm.statement.trim() || disputeForm.statement.trim().length < 10) {
      toast.warning('Please enter a clear objection statement (at least 10 characters).');
      return;
    }
    setSubmittingDispute(true);
    try {
      const fd = new FormData();
      fd.append('reason_type', disputeForm.reason_type);
      fd.append('statement', disputeForm.statement.trim());
      if (disputeForm.reporter_name.trim()) fd.append('reporter_name', disputeForm.reporter_name.trim());
      if (disputeForm.reporter_phone.trim()) fd.append('reporter_phone', disputeForm.reporter_phone.trim());
      if (disputeForm.file) fd.append('file', disputeForm.file);
      const res = await api.upload(`/api/challans/${disputeTarget.id}/disputes`, fd);
      const ref = res?.dispute_ref || res?.dispute?.dispute_ref || 'FILED';
      toast.success(`Objection submitted! Dispute Ref: ${ref}`);
      setDisputeTarget(null);
      runSearch(query);
    } catch (err) {
      toast.error(err?.message || 'Could not submit objection.');
    } finally {
      setSubmittingDispute(false);
    }
  };

  const handlePaySubmit = async () => {
    if (!payTarget) return;
    setPaying(true);
    try {
      if (paymentConfig.razorpay_enabled) {
        const order = await api.post('/api/payments/razorpay/create-order', {
          purpose: 'challan',
          challan_id: payTarget.id,
        });
        if (order?.mode === 'razorpay_test' && order?.order_id) {
          const checkoutRes = await openRazorpayCheckout({
            key_id: order.key_id,
            order_id: order.order_id,
            amount_paise: order.amount_paise,
            currency: order.currency || 'INR',
            name: 'NammaAuto Shivamogga',
            description: `Compounding e-Challan ${payTarget.challan_number} (Test Mode)`,
            prefill: {
              name: user?.full_name || '',
              email: user?.email || '',
              contact: user?.phone || '',
            },
            notes: { purpose: 'challan', challan_id: String(payTarget.id) },
          });
          const verified = await api.post('/api/payments/razorpay/verify', {
            purpose: 'challan',
            challan_id: payTarget.id,
            ...checkoutRes,
          });
          toast.success(
            `Razorpay Test payment verified (${verified?.payment_ref || checkoutRes.razorpay_payment_id}). Status: Paid / Compounded.`
          );
          setPayTarget(null);
          runSearch(query);
          return;
        }
      }

      const res = await api.post(`/api/challans/${payTarget.id}/pay`, {
        payment_method: payMethod,
      });
      toast.success(
        `Simulated payment recorded (${res?.payment_ref || 'PAID'}). Status: Paid / Compounded.`
      );
      setPayTarget(null);
      runSearch(query);
    } catch (err) {
      toast.error(err?.message || 'Payment could not be completed.');
    } finally {
      setPaying(false);
    }
  };

  const mvSections = framework?.mv_act_sections || framework?.sections || [];
  const workflowStages = framework?.workflow_stages || DEFAULT_WORKFLOW_STAGES;
  const officialSources = framework?.official_sources || FALLBACK_SOURCES;
  const bsaNote =
    framework?.bsa_2023_sec_63?.summary ||
    framework?.evidence_standard ||
    'Electronic evidence records retain capture device ID, IST timestamp, SHA-256 hash digest, custodian trail, and access logs aligned with Bharatiya Sakshya Adhiniyam, 2023 (Section 63).';
  const cmvrNote =
    framework?.cmvr_rule_167?.summary ||
    'CMVR Rule 167 / G.S.R. 575(E) (11 Aug 2021) provides the operational framework for electronic monitoring and enforcement notices issued by authorised officers.';

  return (
    <Layout title="Public Citizen e-Challan Portal">
      <div className="mx-auto max-w-6xl space-y-8">
        {/* Hero Banner + Honest Authority Disclaimer */}
        <section className="hero-mesh-3d rounded-3xl p-6 sm:p-8 text-white">
          <div className="float-slow pointer-events-none absolute -top-12 right-12 h-44 w-44 rounded-full bg-auto-500/20 blur-3xl" aria-hidden="true" />
          <div className="relative z-10 space-y-4">
            <div className="inline-flex items-center gap-2 rounded-full border border-auto-400/40 bg-auto-500/15 px-3 py-1 text-xs font-bold text-auto-200 backdrop-blur">
              <Scale className="h-3.5 w-3.5 text-auto-400" />
              Human-Supervised • Evidence-Verified • Contestable
            </div>
            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight">
              Citizen <span className="text-auto-400">e-Challan</span> &amp; Legal Rights Portal
            </h1>
            <p className="max-w-2xl text-sm sm:text-base text-slate-200 leading-relaxed">
              Inspect officer-verified e-Challan notices, verify evidence SHA-256 integrity hashes, download notice PDFs, exercise your right to contest, or compound eligible offences.
            </p>

            {/* Mandatory Honest Legal Authority Banner */}
            <div className="flex items-start gap-2.5 rounded-2xl border border-amber-300/40 bg-amber-500/15 px-4 py-3 text-xs text-amber-100 backdrop-blur">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300 mt-0.5" />
              <p className="leading-relaxed">
                <strong className="text-amber-200">Prototype Legal Notice:</strong> This is an officer-supervised e-Challan prototype using simulated sample evidence and payments. Formal statutory enforcement requires Karnataka Police / Transport Department authorisation and approved court/MoRTH integrations.
              </p>
            </div>
          </div>
        </section>

        {/* Check Challan Search Card */}
        <section className="civic-card-3d p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
            <div>
              <h2 className="text-lg font-extrabold text-navy-900 flex items-center gap-2">
                <div className="icon-cube-3d h-8 w-8 bg-gradient-to-br from-navy-700 to-navy-900 text-auto-400">
                  <Search className="h-4 w-4" />
                </div>
                Check Issued e-Challan Status
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Only officer-verified notices are publicly visible (owner PII is masked). Pending AI detections remain strictly internal until reviewed.
              </p>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              runSearch();
            }}
            className="flex flex-col sm:flex-row gap-2.5"
          >
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Enter Vehicle Reg No (e.g. KA-14-D-9045) or Challan No (SMG-CHL-...)"
                className="input-field pl-10 font-mono text-sm uppercase"
              />
            </div>
            <button type="submit" disabled={searching} className="btn-primary px-6">
              {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              Lookup Notice
            </button>
          </form>

          <div className="mt-3.5 flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Sample Lookups:
            </span>
            {DEMO_LOOKUPS.map((d) => (
              <button
                key={d.query}
                type="button"
                onClick={() => runSearch(d.query)}
                className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-navy-900 shadow-sm transition hover:-translate-y-0.5 hover:border-auto-400 hover:bg-amber-50"
              >
                {d.label}
              </button>
            ))}
          </div>
        </section>

        {/* Search Results */}
        <section className="space-y-4">
          {searching ? (
            <div className="civic-card p-10">
              <LoadingSpinner label="Searching verified e-Challan notices…" />
            </div>
          ) : searchError ? (
            <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 flex items-center gap-2">
              <XCircle className="h-5 w-5 shrink-0 text-red-600" />
              {searchError}
            </div>
          ) : hasSearched && challans.length === 0 ? (
            <EmptyState
              icon={ShieldCheck}
              title="No Issued Challans Found"
              description={`No officer-verified e-Challan notice matched "${query}". Remember: unverified AI detections never appear publicly.`}
            />
          ) : (
            <div className="grid grid-cols-1 gap-5">
              {challans.map((ch) => {
                const isPaid = ch.status === 'paid_compounded' || ch.payment_status === 'paid';
                const isCancelled = ch.status === 'cancelled_after_hearing';
                const isCourt = ch.status === 'referred_to_court';
                const isCompoundable = ch.is_compoundable !== undefined ? Boolean(ch.is_compoundable) : true;
                const disputes = ch.disputes || [];

                return (
                  <Tilt3DCard
                    key={ch.id}
                    maxTilt={1.8}
                    glare={false}
                    className="civic-card-3d overflow-hidden"
                  >
                    {/* Card Header Band */}
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-gradient-to-r from-navy-900 via-navy-800 to-navy-900 px-5 py-3.5 text-white">
                      <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                        <span className="font-mono text-sm font-black text-auto-300">
                          {ch.challan_number}
                        </span>
                        <span className="plate-3d rounded-md px-2.5 py-0.5 font-mono text-xs font-black text-slate-900">
                          {ch.vehicle_reg_number}
                        </span>
                        <StatusBadge status={ch.status} />
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-300 block">
                          Statutory Penalty
                        </span>
                        <span className="text-xl font-black text-auto-400 tabular-nums">
                          {formatINR(ch.statutory_fine_amount)}
                        </span>
                      </div>
                    </div>

                    <div className="p-5 space-y-4">
                      {/* Offence Summary */}
                      <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-lg bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-xs font-bold text-indigo-800">
                              MV Act Sec. {ch.mv_section}
                            </span>
                            <span className="rounded-lg bg-slate-100 border border-slate-200 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                              {humanizeLabel(ch.source_type)}
                            </span>
                            {!isCompoundable && (
                              <span className="rounded-lg bg-red-50 border border-red-200 px-2 py-0.5 text-[11px] font-bold text-red-700">
                                Non-Compoundable (Court Only)
                              </span>
                            )}
                          </div>
                          <h3 className="text-lg font-extrabold text-slate-900">{ch.offence_title}</h3>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3.5 w-3.5 text-auto-600" />
                              {ch.location}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Clock className="h-3.5 w-3.5 text-slate-400" />
                              {formatDateTime(ch.incident_at)}
                            </span>
                            <span className="inline-flex items-center gap-1 font-mono text-[11px]">
                              <Cpu className="h-3.5 w-3.5 text-slate-400" />
                              {ch.device_id || 'DEV-SMG'}
                            </span>
                          </div>
                        </div>

                        {/* SHA-256 Digest Pill */}
                        {ch.evidence_sha256 && (
                          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[10px] max-w-xs shrink-0">
                            <p className="font-bold text-emerald-900 flex items-center gap-1">
                              <Hash className="h-3 w-3 text-emerald-600" />
                              SHA-256 Evidence Seal
                            </p>
                            <p className="mt-0.5 font-mono text-emerald-800 break-all line-clamp-2">
                              {ch.evidence_sha256}
                            </p>
                          </div>
                        )}
                      </div>

                      {/* Metadata Grid */}
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                        <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
                          <span className="text-[10px] font-bold uppercase text-slate-500 block">Masked Owner</span>
                          <span className="font-semibold text-slate-900">{ch.owner_name_masked || ch.owner_name || 'Masked'}</span>
                        </div>
                        <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
                          <span className="text-[10px] font-bold uppercase text-slate-500 block">Issuing Officer</span>
                          <span className="font-semibold text-slate-900 inline-flex items-center gap-1">
                            <UserCheck className="h-3.5 w-3.5 text-emerald-600" />
                            {ch.reviewed_by_name || 'Authorised Officer'}
                          </span>
                          {ch.reviewed_by_badge && (
                            <span className="block font-mono text-[10px] text-slate-500">{ch.reviewed_by_badge}</span>
                          )}
                        </div>
                        <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
                          <span className="text-[10px] font-bold uppercase text-slate-500 block">Notice Proof</span>
                          <span className="font-mono font-semibold text-slate-900">{ch.notice_proof_ref || 'Simulated'}</span>
                          {ch.notice_served_at && (
                            <span className="block text-[10px] text-slate-500">{formatDate(ch.notice_served_at)}</span>
                          )}
                        </div>
                        <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
                          <span className="text-[10px] font-bold uppercase text-slate-500 block">Dispute Deadline</span>
                          <span className="font-semibold text-slate-900">{formatDate(ch.dispute_deadline)}</span>
                          <span className="block text-[10px] text-slate-500">30-day objection right</span>
                        </div>
                      </div>

                      {ch.driver_liability_note && (
                        <p className="rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] text-sky-900">
                          <strong>Liability Note (Sec. 133):</strong> {ch.driver_liability_note}
                        </p>
                      )}

                      {/* Dispute Timeline */}
                      {disputes.length > 0 && (
                        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-2">
                          <p className="text-xs font-extrabold text-amber-950 flex items-center gap-1.5">
                            <Flag className="h-4 w-4 text-amber-700" />
                            Submitted Citizen Objection(s) ({disputes.length})
                          </p>
                          {disputes.map((d) => (
                            <div key={d.id || d.dispute_ref} className="rounded-xl border border-amber-200 bg-white p-3 text-xs space-y-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-mono font-bold text-navy-900">{d.dispute_ref}</span>
                                <StatusBadge status={d.status} />
                              </div>
                              <p className="font-semibold text-slate-800">{humanizeLabel(d.reason_type)}</p>
                              <p className="text-slate-600">{d.statement}</p>
                              <div className="flex flex-wrap gap-3 text-[11px] text-slate-500 pt-0.5">
                                {d.hearing_date && (
                                  <span className="inline-flex items-center gap-1 font-semibold text-navy-900">
                                    <Calendar className="h-3.5 w-3.5 text-auto-600" />
                                    Hearing: {formatDate(d.hearing_date)}
                                  </span>
                                )}
                                {d.authority_remarks && (
                                  <span className="text-emerald-800 font-medium">
                                    Remarks: {d.authority_remarks}
                                  </span>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Action Buttons */}
                      <div className="flex flex-wrap gap-2.5 pt-1 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => openEvidence(ch)}
                          className="btn-secondary py-2 px-3.5 text-xs"
                        >
                          <Eye className="h-4 w-4 text-navy-800" />
                          Evidence &amp; Verify SHA-256
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadPdf(ch)}
                          className="btn-secondary py-2 px-3.5 text-xs"
                        >
                          <FileDown className="h-4 w-4 text-indigo-700" />
                          Download Notice PDF
                        </button>

                        {!isPaid && !isCancelled && !isCourt && (
                          <>
                            <button
                              type="button"
                              onClick={() => openDispute(ch)}
                              className="btn-amber py-2 px-3.5 text-xs"
                            >
                              <Flag className="h-4 w-4" />
                              Contest / Submit Objection
                            </button>
                            <button
                              type="button"
                              onClick={() => setPayTarget(ch)}
                              className="btn-emerald py-2 px-3.5 text-xs ml-auto"
                            >
                              <CreditCard className="h-4 w-4" />
                              {isCompoundable ? `Pay / Compound ${formatINR(ch.statutory_fine_amount)}` : 'View Court Referral'}
                            </button>
                          </>
                        )}

                        {isPaid && ch.payment_ref && (
                          <span className="ml-auto inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800">
                            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                            Compounded • {ch.payment_ref}
                          </span>
                        )}
                      </div>
                    </div>
                  </Tilt3DCard>
                );
              })}
            </div>
          )}
        </section>

        {/* Know Your Rights & Legal Framework Section */}
        <section className="space-y-5 pt-4">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-widest text-indigo-700 flex items-center gap-1.5">
                <BookOpen className="h-3.5 w-3.5" />
                Transparency &amp; Due Process
              </p>
              <h2 className="text-2xl font-extrabold text-navy-900">
                Know Your Rights &amp; Legal Framework
              </h2>
            </div>
          </div>

          {frameworkLoading && !framework ? (
            <LoadingSpinner label="Loading statutory reference framework…" size="sm" />
          ) : (
            <>
              {/* 10-Stage Legally Defensible Workflow Strip */}
              <div className="civic-card-3d p-5">
                <h3 className="text-sm font-extrabold text-navy-900 mb-3">
                  10-Stage Legally Defensible e-Challan Workflow
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {workflowStages.map((stage, i) => {
                    const label = typeof stage === 'string' ? stage : stage.title || `${stage.stage || i + 1}. ${stage.label || ''}`;
                    return (
                      <div
                        key={i}
                        className="rounded-xl border border-slate-200 bg-gradient-to-b from-white to-slate-50 px-2.5 py-2 text-[11px] font-semibold text-slate-800 shadow-sm"
                      >
                        {label}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* CMVR Rule 167 + BSA 2023 Sec 63 */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="civic-card-3d p-5 space-y-2 border-l-4 border-l-indigo-600">
                  <span className="inline-flex rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[10px] font-bold text-indigo-800">
                    Electronic Monitoring Mandate
                  </span>
                  <h3 className="text-base font-extrabold text-navy-900">
                    MV Act Sec. 136A &amp; CMVR Rule 167 / G.S.R. 575(E)
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">{cmvrNote}</p>
                  <p className="text-[11px] text-slate-500">Notification date: 11 August 2021 • Official verification required.</p>
                </div>

                <div className="civic-card-3d p-5 space-y-2 border-l-4 border-l-emerald-600">
                  <span className="inline-flex rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                    Electronic Evidence Standard
                  </span>
                  <h3 className="text-base font-extrabold text-navy-900">
                    Bharatiya Sakshya Adhiniyam, 2023 — Section 63
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">{bsaNote}</p>
                  <p className="text-[11px] text-slate-500">
                    Every sample image in this portal carries a real SHA-256 hash verifiable live.
                  </p>
                </div>
              </div>

              {/* MV Act 1988 Key Sections Table */}
              {mvSections.length > 0 && (
                <div className="civic-card-3d overflow-hidden">
                  <div className="border-b border-slate-200 bg-slate-50 px-5 py-3.5">
                    <h3 className="text-sm font-extrabold text-navy-900">
                      Motor Vehicles Act, 1988 — Reference Sections ({mvSections.length})
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Exact statutory penalties may vary by Karnataka state compounding notifications.
                    </p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50/70 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5">Section</th>
                          <th className="px-4 py-2.5">Offence / Provision</th>
                          <th className="px-4 py-2.5">Default Fine</th>
                          <th className="px-4 py-2.5">Compounding</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {mvSections.map((sec) => {
                          const is136A = String(sec.code).toUpperCase() === '136A';
                          return (
                            <tr
                              key={sec.code}
                              className={is136A ? 'bg-indigo-50/60' : 'hover:bg-slate-50'}
                            >
                              <td className="px-4 py-2.5 font-mono font-bold text-navy-900 whitespace-nowrap">
                                {sec.code}
                                {is136A && (
                                  <span className="ml-1.5 rounded bg-indigo-600 px-1.5 py-0.5 text-[9px] font-bold text-white">
                                    CORE
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-2.5">
                                <p className="font-bold text-slate-900">{sec.title}</p>
                                {sec.summary && (
                                  <p className="text-[11px] text-slate-500 line-clamp-2">{sec.summary}</p>
                                )}
                              </td>
                              <td className="px-4 py-2.5 font-bold text-slate-800 whitespace-nowrap">
                                {Number(sec.default_fine) > 0 ? formatINR(sec.default_fine) : 'Procedural'}
                              </td>
                              <td className="px-4 py-2.5 whitespace-nowrap">
                                {sec.is_compoundable ? (
                                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                    Compoundable
                                  </span>
                                ) : (
                                  <span className="rounded-full bg-red-50 border border-red-200 px-2 py-0.5 text-[10px] font-bold text-red-700">
                                    Court / Info
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Official Government Sources */}
              <div className="civic-card-3d p-5">
                <h3 className="text-sm font-extrabold text-navy-900 mb-3">
                  Official Statutory &amp; Government Sources
                </h3>
                <div className="flex flex-wrap gap-2">
                  {officialSources.map((src, idx) => (
                    <a
                      key={idx}
                      href={src.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-navy-900 shadow-sm transition hover:-translate-y-0.5 hover:border-navy-400"
                    >
                      {src.title || src.label}
                      <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
                    </a>
                  ))}
                </div>
                <p className="mt-2.5 text-[11px] text-slate-500">
                  No fabricated case citations are displayed. Always verify applicable statutory notifications on official Government portals.
                </p>
              </div>
            </>
          )}
        </section>
      </div>

      {/* Evidence Preview & SHA-256 Integrity Modal */}
      <Modal
        open={Boolean(evidenceTarget)}
        onClose={() => setEvidenceTarget(null)}
        title={`Evidence Record — ${evidenceTarget?.challan_number || ''}`}
        subtitle="BSA 2023 Section 63 electronic record metadata & live SHA-256 tamper verification"
        size="lg"
        footer={
          <>
            <button type="button" onClick={() => setEvidenceTarget(null)} className="btn-secondary">
              Close
            </button>
            <button
              type="button"
              onClick={() => handleVerifyIntegrity(evidenceTarget)}
              disabled={verifyingHash}
              className="btn-emerald"
            >
              {verifyingHash ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
              Verify SHA-256 Integrity
            </button>
          </>
        }
      >
        {evidenceTarget && (
          <div className="space-y-4">
            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-900 flex items-center justify-center min-h-[220px]">
              <img
                src={`/api/challans/${evidenceTarget.id}/evidence`}
                alt={`Evidence for ${evidenceTarget.challan_number}`}
                className="max-h-[340px] w-auto object-contain"
              />
            </div>

            {integrityResult && (
              <div
                className={`rounded-2xl border-2 p-4 text-xs space-y-1.5 ${
                  integrityResult.integrity_ok
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                    : 'border-red-300 bg-red-50 text-red-950'
                }`}
              >
                <div className="flex items-center gap-2 font-black text-sm">
                  {integrityResult.integrity_ok ? (
                    <>
                      <ShieldCheck className="h-5 w-5 text-emerald-600" />
                      INTEGRITY VERIFIED — UNMODIFIED FILE
                    </>
                  ) : (
                    <>
                      <ShieldAlert className="h-5 w-5 text-red-600" />
                      INTEGRITY MISMATCH — POTENTIAL TAMPERING
                    </>
                  )}
                </div>
                <p className="font-mono break-all text-[11px]">
                  <strong>Stored:</strong> {integrityResult.stored_sha256}
                </p>
                <p className="font-mono break-all text-[11px]">
                  <strong>Computed:</strong> {integrityResult.computed_sha256}
                </p>
                <p className="text-[11px] opacity-80">
                  Verified at: {formatDateTime(integrityResult.verified_at)} • Size: {integrityResult.file_size_bytes} bytes
                </p>
              </div>
            )}

            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs space-y-2">
              <p className="font-extrabold text-navy-900 flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-emerald-600" />
                BSA 2023 Sec. 63 Record Metadata
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                <div><span className="text-slate-500">Device ID:</span> <strong className="font-mono">{evidenceTarget.device_id}</strong></div>
                <div><span className="text-slate-500">Source:</span> <strong>{humanizeLabel(evidenceTarget.source_type)}</strong></div>
                <div><span className="text-slate-500">Captured At:</span> <strong>{formatDateTime(evidenceTarget.incident_at)}</strong></div>
                <div><span className="text-slate-500">Officer Verified:</span> <strong>{evidenceTarget.reviewed_by_name || 'Officer'}</strong></div>
              </div>
              {evidenceTarget.evidence_sha256 && (
                <p className="font-mono text-[10px] break-all text-slate-600 pt-1 border-t border-slate-200">
                  Digest: {evidenceTarget.evidence_sha256}
                </p>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Contest / Submit Objection Modal */}
      <Modal
        open={Boolean(disputeTarget)}
        onClose={() => setDisputeTarget(null)}
        title={`Contest e-Challan — ${disputeTarget?.challan_number || ''}`}
        subtitle="Exercise your right to object before a hearing authority. Optional supporting proof is hashed SHA-256."
        footer={
          <>
            <button type="button" onClick={() => setDisputeTarget(null)} className="btn-secondary">
              Cancel
            </button>
            <button
              type="submit"
              form="citizen-dispute-form"
              disabled={submittingDispute}
              className="btn-amber"
            >
              {submittingDispute ? <Loader2 className="h-4 w-4 animate-spin" /> : <Flag className="h-4 w-4" />}
              Submit Formal Objection
            </button>
          </>
        }
      >
        <form id="citizen-dispute-form" onSubmit={handleSubmitDispute} className="space-y-4">
          <div>
            <label className="label-text">Reason for Objection *</label>
            <select
              value={disputeForm.reason_type}
              onChange={(e) => setDisputeForm((p) => ({ ...p, reason_type: e.target.value }))}
              className="input-field"
            >
              {DISPUTE_REASONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="label-text">Your Name</label>
              <input
                value={disputeForm.reporter_name}
                onChange={(e) => setDisputeForm((p) => ({ ...p, reporter_name: e.target.value }))}
                placeholder="Registered owner / driver"
                className="input-field"
              />
            </div>
            <div>
              <label className="label-text">Contact Phone</label>
              <input
                value={disputeForm.reporter_phone}
                onChange={(e) => setDisputeForm((p) => ({ ...p, reporter_phone: e.target.value }))}
                placeholder="For hearing notice"
                className="input-field"
              />
            </div>
          </div>
          <div>
            <label className="label-text">Detailed Statement *</label>
            <textarea
              rows={3}
              required
              minLength={10}
              value={disputeForm.statement}
              onChange={(e) => setDisputeForm((p) => ({ ...p, statement: e.target.value }))}
              placeholder="Explain clearly why this notice is contested (e.g., different vehicle, another driver under Sec. 133, unclear evidence)…"
              className="input-field"
            />
          </div>
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 text-xs hover:border-navy-600 transition">
            <span className="truncate text-slate-700 font-medium">
              {disputeForm.file ? `Attached: ${disputeForm.file.name}` : 'Optional: Attach supporting proof (JPG, PNG, PDF)'}
            </span>
            <Upload className="h-4 w-4 text-slate-400 shrink-0" />
            <input
              type="file"
              accept=".jpg,.jpeg,.png,.webp,.pdf"
              className="hidden"
              onChange={(e) => setDisputeForm((p) => ({ ...p, file: e.target.files?.[0] || null }))}
            />
          </label>
        </form>
      </Modal>

      {/* Pay / Compound Modal */}
      <Modal
        open={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        title={`Pay / Compound — ${payTarget?.challan_number || ''}`}
        subtitle={
          paymentConfig.razorpay_enabled
            ? 'Razorpay Test Mode checkout — HMAC-SHA256 verified server-side.'
            : 'Simulated demo compounding gateway — no real money is deducted.'
        }
        footer={
          <>
            <button type="button" onClick={() => setPayTarget(null)} className="btn-secondary">
              Cancel
            </button>
            {payTarget && (payTarget.is_compoundable === undefined || payTarget.is_compoundable) && (
              <button
                type="button"
                onClick={handlePaySubmit}
                disabled={paying}
                className="btn-emerald"
              >
                {paying ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                {paymentConfig.razorpay_enabled
                  ? `Pay ${formatINR(payTarget.statutory_fine_amount)} (Razorpay Test Mode)`
                  : `Confirm Simulated Payment ${formatINR(payTarget.statutory_fine_amount)}`}
              </button>
            )}
          </>
        }
      >
        {payTarget && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 flex items-center justify-between">
              <div>
                <p className="text-xs font-bold text-slate-500">MV Act Sec. {payTarget.mv_section}</p>
                <p className="text-sm font-extrabold text-slate-900">{payTarget.offence_title}</p>
              </div>
              <p className="text-2xl font-black text-navy-900">{formatINR(payTarget.statutory_fine_amount)}</p>
            </div>

            {payTarget.is_compoundable === false ? (
              <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-xs text-red-900">
                <strong>Non-Compoundable Offence:</strong> This offence cannot be compounded online and must be adjudicated before the competent court.
              </div>
            ) : (
              <>
                <div className="grid grid-cols-4 gap-2">
                  {PAY_METHODS.map((m) => {
                    const Icon = m.icon;
                    const active = payMethod === m.id;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setPayMethod(m.id)}
                        className={`flex flex-col items-center gap-1 rounded-xl border py-2.5 text-xs font-bold transition ${
                          active
                            ? 'border-navy-900 bg-navy-900 text-white shadow-sm'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <Icon className="h-4 w-4" />
                        {m.label}
                      </button>
                    );
                  })}
                </div>
                <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900">
                  <strong>Your Right Remains Protected:</strong> You are never forced to pay without reviewing evidence. If you disagree with this notice, close this modal and click <strong>Contest / Submit Objection</strong> instead.
                </p>
              </>
            )}
          </div>
        )}
      </Modal>
    </Layout>
  );
}
