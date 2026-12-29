import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  MessageSquareWarning,
  Sparkles,
  Upload,
  Search,
  CheckCircle2,
  ShieldAlert,
  Clock,
  FileText,
  IndianRupee,
  Loader2,
  Info,
} from 'lucide-react';
import Layout from '../../components/Layout';
import StatusBadge from '../../components/StatusBadge';
import EmptyState from '../../components/EmptyState';
import LoadingSpinner from '../../components/LoadingSpinner';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useToast } from '../../lib/toast';
import {
  GRIEVANCE_CATEGORY_LABELS,
  cn,
  formatDateTime,
  formatINR,
  humanizeLabel,
} from '../../lib/format';

export default function GrievancePortal() {
  const { user, isAuthenticated } = useAuth();
  const toast = useToast();
  const [searchParams] = useSearchParams();

  const [tab, setTab] = useState('submit'); // submit | track

  // Submit form state
  const [myTrips, setMyTrips] = useState([]);
  const [tripId, setTripId] = useState(searchParams.get('tripId') || '');
  const [driverCode, setDriverCode] = useState(searchParams.get('driverCode') || '');
  const [vehicleReg, setVehicleReg] = useState(searchParams.get('vehicleReg') || '');
  const [category, setCategory] = useState(searchParams.get('category') || 'auto');
  const [description, setDescription] = useState('');
  const [incidentLocation, setIncidentLocation] = useState('');
  const [chargedAmount, setChargedAmount] = useState('');
  const [expectedAmount, setExpectedAmount] = useState(searchParams.get('expected') || '');
  const [reporterName, setReporterName] = useState('');
  const [reporterPhone, setReporterPhone] = useState('');
  const [evidenceFile, setEvidenceFile] = useState(null);

  // AI-assisted classifier preview
  const [aiPreview, setAiPreview] = useState(null);
  const [classifying, setClassifying] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submittedResult, setSubmittedResult] = useState(null);

  // Tracking & My complaints
  const [trackInput, setTrackInput] = useState('');
  const [trackLoading, setTrackLoading] = useState(false);
  const [trackedComplaint, setTrackedComplaint] = useState(null);
  const [myComplaints, setMyComplaints] = useState([]);
  const [loadingComplaints, setLoadingComplaints] = useState(false);

  useEffect(() => {
    if (user) {
      setReporterName((prev) => prev || user.full_name || '');
      setReporterPhone((prev) => prev || user.phone || '');
    }
  }, [user]);

  useEffect(() => {
    if (!isAuthenticated) return;
    api
      .get('/api/trips')
      .then((d) => {
        const list = Array.isArray(d) ? d : d?.trips || d?.items || [];
        setMyTrips(list);
      })
      .catch(() => {});
  }, [isAuthenticated]);

  const loadMyComplaints = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoadingComplaints(true);
    try {
      const data = await api.get('/api/grievances');
      const list = Array.isArray(data) ? data : data?.grievances || data?.items || [];
      setMyComplaints(list);
    } catch {
      setMyComplaints([]);
    } finally {
      setLoadingComplaints(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (tab === 'track' && isAuthenticated) {
      loadMyComplaints();
    }
  }, [tab, isAuthenticated, loadMyComplaints]);

  // Debounced AI-Assisted Auto-Categorization
  useEffect(() => {
    const text = description.trim();
    if (text.length < 10) {
      setAiPreview(null);
      return undefined;
    }
    let active = true;
    const timer = setTimeout(async () => {
      setClassifying(true);
      try {
        const res = await api.post('/api/grievances/classify', { description: text });
        if (active) setAiPreview(res);
      } catch {
        if (active) setAiPreview(null);
      } finally {
        if (active) setClassifying(false);
      }
    }, 350);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [description]);

  const effectiveCategory =
    category === 'auto' ? aiPreview?.category || 'other' : category;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (description.trim().length < 10) {
      toast.warning('Please describe the incident in at least 10 characters.');
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        trip_id: tripId ? Number(tripId) : undefined,
        driver_code: driverCode.trim() || undefined,
        vehicle_reg_number: vehicleReg.trim().toUpperCase() || undefined,
        category: category === 'auto' ? undefined : category,
        description: description.trim(),
        reporter_name: reporterName.trim() || undefined,
        reporter_phone: reporterPhone.trim() || undefined,
        charged_amount: chargedAmount !== '' ? Number(chargedAmount) : undefined,
        expected_amount: expectedAmount !== '' ? Number(expectedAmount) : undefined,
        incident_location: incidentLocation.trim() || undefined,
      };
      const res = await api.post('/api/grievances', payload);
      const grievance = res?.grievance || res;

      // Upload optional evidence photo/document if authenticated & file selected
      if (evidenceFile && grievance?.id && isAuthenticated) {
        try {
          const fd = new FormData();
          fd.append('owner_type', 'grievance');
          fd.append('owner_id', String(grievance.id));
          fd.append('doc_type', 'evidence');
          fd.append('file', evidenceFile);
          await api.upload('/api/documents/upload', fd);
          toast.success('Evidence document attached securely.');
        } catch (uploadErr) {
          toast.warning(`Complaint saved, but evidence upload failed: ${uploadErr.message}`);
        }
      }

      setSubmittedResult(grievance);
      toast.success(`Complaint registered! Ref: ${grievance.complaint_ref}`);
      setDescription('');
      setChargedAmount('');
      setEvidenceFile(null);
    } catch (err) {
      toast.error(err.message || 'Could not submit grievance.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTrack = async (e) => {
    if (e) e.preventDefault();
    const ref = trackInput.trim().toUpperCase();
    if (!ref) {
      toast.warning('Enter a complaint reference number (e.g. SMG-CMP-…).');
      return;
    }
    setTrackLoading(true);
    setTrackedComplaint(null);
    try {
      const data = await api.get(`/api/grievances/track/${encodeURIComponent(ref)}`);
      setTrackedComplaint(data?.grievance || data);
    } catch (err) {
      toast.error(err.message || 'No complaint found with that reference number.');
    } finally {
      setTrackLoading(false);
    }
  };

  return (
    <Layout title="Grievance & Safety Portal">
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-red-600">
              Citizen Safety &amp; Enforcement
            </p>
            <h1 className="text-2xl font-extrabold text-slate-900">
              Passenger Grievance Portal
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              Report overcharging, refusal of service, misconduct, or QR mismatches directly to
              Shivamogga Traffic Police.
            </p>
          </div>
          <div className="flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm shrink-0">
            <button
              type="button"
              onClick={() => setTab('submit')}
              className={cn(
                'rounded-lg px-4 py-2 text-xs font-bold transition',
                tab === 'submit'
                  ? 'bg-navy-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              )}
            >
              Submit Complaint
            </button>
            <button
              type="button"
              onClick={() => setTab('track')}
              className={cn(
                'rounded-lg px-4 py-2 text-xs font-bold transition',
                tab === 'track'
                  ? 'bg-navy-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              )}
            >
              Track &amp; My Complaints
            </button>
          </div>
        </div>

        {/* SUBMIT TAB */}
        {tab === 'submit' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8">
              {submittedResult ? (
                <div className="civic-card overflow-hidden border-2 border-emerald-500">
                  <div className="bg-emerald-600 px-6 py-5 text-white flex items-center gap-3">
                    <CheckCircle2 className="h-8 w-8 shrink-0" />
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-emerald-100">
                        Grievance Registered Successfully
                      </p>
                      <h2 className="text-2xl font-extrabold font-mono">
                        {submittedResult.complaint_ref}
                      </h2>
                    </div>
                  </div>
                  <div className="p-6 space-y-4">
                    <p className="text-sm text-slate-700">
                      Save your unique reference number{' '}
                      <strong className="font-mono text-navy-900">
                        {submittedResult.complaint_ref}
                      </strong>{' '}
                      to track officer review and resolution updates anytime.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <StatusBadge status={submittedResult.status || 'submitted'} />
                      <span className="rounded-full bg-slate-100 border border-slate-200 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                        {GRIEVANCE_CATEGORY_LABELS[submittedResult.category] ||
                          humanizeLabel(submittedResult.category)}
                      </span>
                      {submittedResult.severity && (
                        <StatusBadge status={submittedResult.severity} />
                      )}
                    </div>
                    {submittedResult.repeat_alert_flag ? (
                      <div className="flex items-start gap-2 rounded-xl bg-red-50 border border-red-200 p-3 text-xs text-red-800">
                        <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                        <span>
                          <strong>Repeat-offender alert triggered:</strong> Multiple complaints
                          exist against this driver/vehicle. Prioritized for Traffic Police review.
                        </span>
                      </div>
                    ) : null}
                    <div className="flex flex-wrap gap-3 pt-2">
                      <button
                        type="button"
                        onClick={() => {
                          setTrackInput(submittedResult.complaint_ref);
                          setTab('track');
                        }}
                        className="btn-primary"
                      >
                        <Search className="h-4 w-4" />
                        Track This Complaint
                      </button>
                      <button
                        type="button"
                        onClick={() => setSubmittedResult(null)}
                        className="btn-secondary"
                      >
                        File Another Report
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="civic-card p-5 sm:p-6 space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {isAuthenticated && myTrips.length > 0 && (
                      <div className="sm:col-span-2">
                        <label className="label-text">Link Recent Trip (Optional)</label>
                        <select
                          value={tripId}
                          onChange={(e) => {
                            const val = e.target.value;
                            setTripId(val);
                            const matched = myTrips.find((t) => String(t.id) === String(val));
                            if (matched) {
                              if (matched.vehicle_reg_number)
                                setVehicleReg(matched.vehicle_reg_number);
                              if (matched.driver_code) setDriverCode(matched.driver_code);
                              if (matched.final_fare || matched.estimated_fare) {
                                setExpectedAmount(
                                  String(matched.final_fare || matched.estimated_fare)
                                );
                              }
                            }
                          }}
                          className="input-field"
                        >
                          <option value="">Not linked to a booked trip</option>
                          {myTrips.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.trip_ref} — {t.pickup_name} → {t.drop_name} (
                              {formatINR(t.final_fare || t.estimated_fare)})
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div>
                      <label className="label-text">Vehicle Reg. No. (Optional)</label>
                      <input
                        type="text"
                        value={vehicleReg}
                        onChange={(e) => setVehicleReg(e.target.value.toUpperCase())}
                        placeholder="e.g., KA-14-D-9045"
                        className="input-field font-mono uppercase"
                      />
                    </div>
                    <div>
                      <label className="label-text">Driver Code (Optional)</label>
                      <input
                        type="text"
                        value={driverCode}
                        onChange={(e) => setDriverCode(e.target.value.toUpperCase())}
                        placeholder="e.g., SMG-DRV-004"
                        className="input-field font-mono uppercase"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="label-text">Incident Description *</label>
                    <textarea
                      rows={4}
                      required
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Explain what happened clearly (e.g., Auto driver demanded ₹180 extra instead of ₹110 official fare near City Bus Stand and refused to show QR code)…"
                      className="input-field"
                    />
                    <p className="mt-1 text-[11px] text-slate-400">
                      As you type, our AI-assisted categorizer suggests a category &amp; severity.
                      Traffic Police officers always review before enforcement.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="label-text">Category</label>
                      <select
                        value={category}
                        onChange={(e) => setCategory(e.target.value)}
                        className="input-field"
                      >
                        <option value="auto">
                          Auto-Detect{' '}
                          {aiPreview?.category
                            ? `(Suggested: ${
                                GRIEVANCE_CATEGORY_LABELS[aiPreview.category] || aiPreview.category
                              })`
                            : ''}
                        </option>
                        {Object.entries(GRIEVANCE_CATEGORY_LABELS).map(([val, label]) => (
                          <option key={val} value={val}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="label-text">Incident Location</label>
                      <input
                        type="text"
                        value={incidentLocation}
                        onChange={(e) => setIncidentLocation(e.target.value)}
                        placeholder="e.g., City Bus Stand Gate 1"
                        className="input-field"
                      />
                    </div>
                  </div>

                  {/* Overcharging Fare Comparison */}
                  {(effectiveCategory === 'overcharging' || chargedAmount || expectedAmount) && (
                    <div className="grid grid-cols-2 gap-4 rounded-xl bg-amber-50/70 border border-amber-200 p-4">
                      <div>
                        <label className="label-text flex items-center gap-1">
                          <IndianRupee className="h-3 w-3" />
                          Expected Official Fare
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={expectedAmount}
                          onChange={(e) => setExpectedAmount(e.target.value)}
                          placeholder="e.g., 280"
                          className="input-field bg-white"
                        />
                      </div>
                      <div>
                        <label className="label-text flex items-center gap-1">
                          <IndianRupee className="h-3 w-3 text-red-600" />
                          Amount Demanded / Charged
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={chargedAmount}
                          onChange={(e) => setChargedAmount(e.target.value)}
                          placeholder="e.g., 450"
                          className="input-field bg-white"
                        />
                      </div>
                    </div>
                  )}

                  {/* Reporter Contact */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                    <div>
                      <label className="label-text">Your Name</label>
                      <input
                        type="text"
                        value={reporterName}
                        onChange={(e) => setReporterName(e.target.value)}
                        placeholder="Optional / Anonymous"
                        className="input-field"
                      />
                    </div>
                    <div>
                      <label className="label-text">Phone Number</label>
                      <input
                        type="tel"
                        value={reporterPhone}
                        onChange={(e) => setReporterPhone(e.target.value)}
                        placeholder="For resolution SMS updates"
                        className="input-field"
                      />
                    </div>
                  </div>

                  {/* Optional Evidence Upload */}
                  <div>
                    <label className="label-text flex items-center gap-1.5">
                      <Upload className="h-3.5 w-3.5" />
                      Evidence Photo / Document (Optional)
                    </label>
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,.pdf"
                      disabled={!isAuthenticated}
                      onChange={(e) => setEvidenceFile(e.target.files?.[0] || null)}
                      className="input-field text-xs file:mr-3 file:rounded-lg file:border-0 file:bg-navy-900 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-white disabled:cursor-not-allowed"
                    />
                    <p className="mt-1 text-[11px] text-slate-500">
                      {isAuthenticated
                        ? 'JPG, PNG, WebP, or PDF up to 5MB. Stored securely outside public directories.'
                        : 'Sign in to attach photo/PDF evidence files to your complaint.'}
                    </p>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="btn-danger w-full py-3 text-sm"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Registering Grievance…
                      </>
                    ) : (
                      <>
                        <MessageSquareWarning className="h-4 w-4" />
                        Submit Safety Grievance
                      </>
                    )}
                  </button>
                </form>
              )}
            </div>

            {/* Live AI-Assisted Categorizer Sidebar */}
            <div className="lg:col-span-4 space-y-4 lg:sticky lg:top-20">
              <div className="civic-card p-5 space-y-3 border-2 border-navy-100">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-5 w-5 text-auto-500" />
                    <h3 className="text-sm font-extrabold text-navy-900">
                      AI-Assisted Categorization
                    </h3>
                  </div>
                  {classifying && <Loader2 className="h-4 w-4 animate-spin text-navy-700" />}
                </div>

                {aiPreview ? (
                  <div className="space-y-3 text-xs">
                    <div className="rounded-xl bg-navy-50 border border-navy-100 p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600">Suggested Category</span>
                        <span className="font-extrabold text-navy-900">
                          {GRIEVANCE_CATEGORY_LABELS[aiPreview.category] ||
                            humanizeLabel(aiPreview.category)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600">Suggested Severity</span>
                        <StatusBadge status={aiPreview.severity} />
                      </div>
                      <div>
                        <div className="flex justify-between text-[11px] mb-1">
                          <span className="text-slate-500">Confidence Score</span>
                          <span className="font-bold text-navy-900">
                            {Math.round(
                              Number(aiPreview.confidence || 0) <= 1
                                ? Number(aiPreview.confidence || 0) * 100
                                : Number(aiPreview.confidence || 0)
                            )}
                            %
                          </span>
                        </div>
                        <div className="h-2 w-full rounded-full bg-slate-200 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-auto-500 transition-all"
                            style={{
                              width: `${Math.min(
                                100,
                                Math.round(
                                  Number(aiPreview.confidence || 0) <= 1
                                    ? Number(aiPreview.confidence || 0) * 100
                                    : Number(aiPreview.confidence || 0)
                                )
                              )}%`,
                            }}
                          />
                        </div>
                      </div>
                    </div>

                    {Array.isArray(aiPreview.matched_keywords) &&
                      aiPreview.matched_keywords.length > 0 && (
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                            Matched Keywords
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {aiPreview.matched_keywords.map((kw) => (
                              <span
                                key={kw}
                                className="rounded-lg bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900"
                              >
                                {kw}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                    <div className="flex items-start gap-2 rounded-xl bg-slate-50 border border-slate-200 p-2.5 text-[11px] text-slate-600">
                      <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-navy-700" />
                      <span>
                        {aiPreview.note ||
                          'AI-assisted suggestion — Traffic Police officer reviews before any enforcement action.'}
                      </span>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Start typing your complaint description (at least 10 characters) to see live
                    automatic categorization, matched keywords, and severity triage.
                  </p>
                )}
              </div>

              <div className="civic-card p-4 bg-slate-50 text-xs text-slate-600 space-y-1.5">
                <p className="font-bold text-slate-900">Emergency Helpline</p>
                <p>
                  For immediate road danger or safety emergencies, dial{' '}
                  <strong className="text-red-700 font-mono">112</strong> (Karnataka Police
                  Emergency) or contact Shivamogga Traffic Police control room.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* TRACK & MY COMPLAINTS TAB */}
        {tab === 'track' && (
          <div className="space-y-6">
            {/* Reference Tracker */}
            <div className="civic-card p-5 space-y-4">
              <h2 className="text-base font-extrabold text-slate-900">
                Track Any Complaint by Reference Number
              </h2>
              <form onSubmit={handleTrack} className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={trackInput}
                    onChange={(e) => setTrackInput(e.target.value)}
                    placeholder="Enter Complaint Ref (e.g., SMG-CMP-2026-0001)…"
                    className="input-field pl-9 font-mono uppercase"
                  />
                </div>
                <button type="submit" disabled={trackLoading} className="btn-primary shrink-0">
                  {trackLoading ? 'Searching…' : 'Track Status'}
                </button>
              </form>

              {trackedComplaint && (
                <div className="rounded-2xl border-2 border-navy-200 bg-navy-50/40 p-4 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-extrabold text-navy-900">
                        {trackedComplaint.complaint_ref}
                      </span>
                      <StatusBadge status={trackedComplaint.status} />
                      {trackedComplaint.severity && (
                        <StatusBadge status={trackedComplaint.severity} />
                      )}
                    </div>
                    <span className="text-slate-500">
                      Filed {formatDateTime(trackedComplaint.created_at)}
                    </span>
                  </div>
                  <p className="font-semibold text-slate-800">
                    Category:{' '}
                    {GRIEVANCE_CATEGORY_LABELS[trackedComplaint.category] ||
                      humanizeLabel(trackedComplaint.category)}
                  </p>
                  {trackedComplaint.resolution_summary && (
                    <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-emerald-900">
                      <p className="font-bold">Police Resolution Summary</p>
                      <p className="mt-0.5">{trackedComplaint.resolution_summary}</p>
                    </div>
                  )}
                  {((Array.isArray(trackedComplaint.timeline) && trackedComplaint.timeline) ||
                    (Array.isArray(trackedComplaint.events) && trackedComplaint.events) ||
                    []).length > 0 && (
                    <div className="pt-2 border-t border-slate-200 space-y-2">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Status Timeline
                      </p>
                      {(trackedComplaint.timeline || trackedComplaint.events).map((ev, idx) => (
                        <div key={ev.id || idx} className="flex items-start gap-2.5">
                          <Clock className="h-3.5 w-3.5 text-navy-700 mt-0.5 shrink-0" />
                          <div>
                            <p className="font-semibold text-slate-800">{ev.message}</p>
                            <p className="text-[10px] text-slate-500">
                              {ev.actor_name ? `${ev.actor_name} • ` : ''}
                              {formatDateTime(ev.created_at)}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* My Submitted Complaints */}
            {isAuthenticated && (
              <div className="space-y-3">
                <h2 className="text-lg font-extrabold text-slate-900">My Submitted Complaints</h2>
                {loadingComplaints ? (
                  <LoadingSpinner label="Loading your complaints…" />
                ) : myComplaints.length === 0 ? (
                  <EmptyState
                    icon={FileText}
                    title="No complaints filed yet"
                    description="Any safety or fare complaints you submit will appear here with live police resolution updates."
                  />
                ) : (
                  <div className="space-y-3">
                    {myComplaints.map((g) => (
                      <div key={g.id} className="civic-card p-5 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-extrabold text-navy-900">
                                {g.complaint_ref}
                              </span>
                              <StatusBadge status={g.status} />
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700">
                                {GRIEVANCE_CATEGORY_LABELS[g.category] || humanizeLabel(g.category)}
                              </span>
                              {g.severity && <StatusBadge status={g.severity} />}
                            </div>
                            <p className="mt-2 text-sm text-slate-800">{g.description}</p>
                          </div>
                          <span className="text-[11px] text-slate-500 shrink-0">
                            {formatDateTime(g.created_at)}
                          </span>
                        </div>

                        {(g.charged_amount || g.expected_amount) && (
                          <p className="text-xs text-slate-600">
                            Expected: <strong>{formatINR(g.expected_amount)}</strong> • Charged:{' '}
                            <strong className="text-red-700">{formatINR(g.charged_amount)}</strong>
                          </p>
                        )}

                        {g.officer_notes && (
                          <div className="rounded-xl bg-sky-50 border border-sky-200 px-3.5 py-2.5 text-xs text-sky-900">
                            <strong>Officer Notes:</strong> {g.officer_notes}
                          </div>
                        )}
                        {g.resolution_summary && (
                          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-900">
                            <strong>Resolution:</strong> {g.resolution_summary}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </Layout>
  );
}
