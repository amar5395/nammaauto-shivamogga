import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  User,
  Car,
  Upload,
  CheckCircle2,
  ArrowLeft,
  ArrowRight,
  FileCheck2,
  ShieldCheck,
  Sparkles,
  Loader2,
} from 'lucide-react';
import { BrandLogo } from '../../components/Layout';
import { useAuth } from '../../lib/auth';
import { useToast } from '../../lib/toast';
import { api } from '../../lib/api';

function futureDate(years = 2) {
  const d = new Date();
  d.setFullYear(d.getFullYear() + years);
  return d.toISOString().slice(0, 10);
}

export default function DriverRegisterPage() {
  const { registerDriver } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [step, setStep] = useState(1); // 1: driver info, 2: vehicle & permit, 3: document upload & done
  const [stands, setStands] = useState([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState(null); // { user, driver, vehicle }
  const [uploads, setUploads] = useState({}); // { key: { status, name } }
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrDocType, setOcrDocType] = useState('rc');
  const [ocrNotice, setOcrNotice] = useState(null); // { tone, text }

  const handleGeminiOcr = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setOcrLoading(true);
    setOcrNotice(null);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('doc_type', ocrDocType);
      const res = await api.upload('/api/ocr/extract-document', fd);
      if (res?.mode === 'fallback_unconfigured' || res?.ok === false) {
        const msg =
          res?.message ||
          'Add GEMINI_API_KEY in backend/.env to enable live AI OCR auto-fill. Manual entry continues normally.';
        setOcrNotice({ tone: 'amber', text: msg });
        toast.info('Gemini OCR not configured yet — continue manually or add key in backend/.env.');
      } else if (res?.fields) {
        const f = res.fields;
        const allowed = [
          'full_name',
          'license_number',
          'license_expiry',
          'vehicle_reg_number',
          'chassis_no',
          'permit_number',
          'permit_expiry',
        ];
        const filled = [];
        setForm((prev) => {
          const next = { ...prev };
          for (const k of allowed) {
            if (f[k] && String(f[k]).trim()) {
              next[k] = k === 'vehicle_reg_number' ? String(f[k]).trim().toUpperCase() : String(f[k]).trim();
              filled.push(k.replace(/_/g, ' '));
            }
          }
          return next;
        });
        if (filled.length > 0) {
          setOcrNotice({
            tone: 'emerald',
            text: `Auto-filled from ${file.name}: ${filled.join(', ')}. Please review before submitting!`,
          });
          toast.success(`Gemini OCR filled ${filled.length} field(s)!`);
        } else {
          setOcrNotice({
            tone: 'amber',
            text: 'No matching fields were clearly detected — please verify or fill manually.',
          });
        }
      }
    } catch (err) {
      setOcrNotice({ tone: 'amber', text: err?.message || 'OCR failed — please fill fields manually.' });
      toast.warning(err?.message || 'Could not run AI OCR.');
    } finally {
      setOcrLoading(false);
      e.target.value = '';
    }
  };

  const [form, setForm] = useState({
    // Step 1
    full_name: '',
    email: '',
    phone: '',
    password: '',
    address: '',
    license_number: '',
    license_expiry: futureDate(5),
    emergency_contact: '',
    // Step 2
    vehicle_reg_number: '',
    vehicle_type: 'Auto-Rickshaw (3-Wheeler)',
    fuel_type: 'LPG',
    chassis_no: '',
    seating_capacity: 3,
    home_stand_id: '',
    permit_number: '',
    permit_expiry: futureDate(2),
    insurance_expiry: futureDate(1),
    fc_expiry: futureDate(1),
  });

  useEffect(() => {
    api
      .get('/api/stands')
      .then((res) => {
        const list = Array.isArray(res) ? res : res?.stands || res?.items || [];
        setStands(list);
        if (list.length > 0 && !form.home_stand_id) {
          setForm((p) => ({ ...p, home_stand_id: String(list[0].id) }));
        }
      })
      .catch(() => {});
  }, []);

  const update = (field) => (e) => setForm((p) => ({ ...p, [field]: e.target.value }));

  const goStep2 = (e) => {
    e.preventDefault();
    setError('');
    if (form.password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }
    setStep(2);
  };

  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const payload = {
        ...form,
        seating_capacity: Number(form.seating_capacity) || 3,
        home_stand_id: form.home_stand_id ? Number(form.home_stand_id) : null,
      };
      const res = await registerDriver(payload);
      setCreated(res);
      setStep(3);
      toast.success('Registration submitted! Pending Traffic Police verification.');
    } catch (err) {
      setError(err?.message || 'Could not complete registration. Please check fields.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDocUpload = async (key, ownerType, docType, file) => {
    if (!file || !created) return;
    const ownerId = ownerType === 'driver' ? created.driver?.id : created.vehicle?.id;
    if (!ownerId) return;

    setUploads((p) => ({ ...p, [key]: { status: 'uploading', name: file.name } }));
    try {
      const fd = new FormData();
      fd.append('owner_type', ownerType);
      fd.append('owner_id', String(ownerId));
      fd.append('doc_type', docType);
      fd.append('file', file);
      await api.upload('/api/documents/upload', fd);
      setUploads((p) => ({ ...p, [key]: { status: 'done', name: file.name } }));
      toast.success(`${file.name} uploaded successfully.`);
    } catch (err) {
      setUploads((p) => ({ ...p, [key]: { status: 'error', name: err?.message || 'Upload failed' } }));
      toast.error(err?.message || 'Document upload failed.');
    }
  };

  const steps = [
    { num: 1, label: 'Driver & Licence', icon: User },
    { num: 2, label: 'Vehicle & Permit', icon: Car },
    { num: 3, label: 'Upload Docs', icon: Upload },
  ];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4 sm:px-6">
          <Link to="/">
            <BrandLogo />
          </Link>
          <Link to="/login" className="btn-secondary py-2 px-3 text-xs">
            <ArrowLeft className="h-3.5 w-3.5" />
            Sign In
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8 sm:px-6">
        <div className="mb-6 text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">
            <ShieldCheck className="h-3.5 w-3.5" />
            Shivamogga Traffic Police • Auto Driver Onboarding
          </span>
          <h1 className="mt-3 text-2xl sm:text-3xl font-extrabold text-navy-900">
            Register Driver &amp; Vehicle
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Applications are reviewed by Traffic Police before QR verification becomes ACTIVE.
          </p>
        </div>

        {/* Stepper */}
        <div className="mb-6 grid grid-cols-3 gap-2 sm:gap-4">
          {steps.map((s) => {
            const Icon = s.icon;
            const active = step === s.num;
            const done = step > s.num;
            return (
              <div
                key={s.num}
                className={`flex items-center gap-2.5 rounded-2xl border px-3 py-3 transition ${
                  active
                    ? 'border-navy-900 bg-navy-900 text-white shadow-sm'
                    : done
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 bg-white text-slate-500'
                }`}
              >
                <div
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                    active ? 'bg-auto-500 text-navy-950' : done ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-500'
                  }`}
                >
                  {done ? <CheckCircle2 className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
                </div>
                <span className="truncate text-xs sm:text-sm font-bold">{s.label}</span>
              </div>
            );
          })}
        </div>

        <div className="civic-card p-6 sm:p-8">
          {error && (
            <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
              {error}
            </div>
          )}

          {/* STEP 1 */}
          {step === 1 && (
            <form onSubmit={goStep2} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="label-text">Driver Full Name *</label>
                  <input required value={form.full_name} onChange={update('full_name')} placeholder="e.g. Manjunath B" className="input-field" />
                </div>
                <div>
                  <label className="label-text">Mobile Number *</label>
                  <input required type="tel" value={form.phone} onChange={update('phone')} placeholder="9845012345" className="input-field" />
                </div>
                <div>
                  <label className="label-text">Email Address *</label>
                  <input required type="email" value={form.email} onChange={update('email')} placeholder="driver@example.com" className="input-field" />
                </div>
                <div>
                  <label className="label-text">Password *</label>
                  <input required type="password" minLength={6} value={form.password} onChange={update('password')} placeholder="Min. 6 characters" className="input-field" />
                </div>
                <div>
                  <label className="label-text">Driving Licence No. *</label>
                  <input required value={form.license_number} onChange={update('license_number')} placeholder="KA14 20200012345" className="input-field font-mono" />
                </div>
                <div>
                  <label className="label-text">Licence Expiry Date *</label>
                  <input required type="date" value={form.license_expiry} onChange={update('license_expiry')} className="input-field" />
                </div>
                <div>
                  <label className="label-text">Emergency Contact</label>
                  <input type="tel" value={form.emergency_contact} onChange={update('emergency_contact')} placeholder="Family member number" className="input-field" />
                </div>
                <div>
                  <label className="label-text">Residential Address</label>
                  <input value={form.address} onChange={update('address')} placeholder="Area, Shivamogga" className="input-field" />
                </div>
              </div>

              <div className="flex justify-end pt-3 border-t border-slate-100">
                <button type="submit" className="btn-primary px-6">
                  Next: Vehicle &amp; Permit
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </form>
          )}

          {/* STEP 2 */}
          {step === 2 && (
            <form onSubmit={handleRegisterSubmit} className="space-y-4">
              {/* Auto-Fill with Gemini AI OCR Panel */}
              <div className="rounded-2xl border border-indigo-200 bg-gradient-to-r from-indigo-50/90 via-white to-sky-50/80 p-4 space-y-2.5 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="icon-cube-3d h-8 w-8 bg-gradient-to-br from-indigo-600 to-navy-900 text-auto-300">
                      <Sparkles className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-xs font-extrabold text-navy-900">Auto-Fill with Gemini AI OCR</p>
                      <p className="text-[11px] text-slate-500">
                        Upload RC, Driving Licence, or Permit photo to pre-fill fields automatically.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={ocrDocType}
                      onChange={(e) => setOcrDocType(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700"
                      disabled={ocrLoading}
                    >
                      <option value="rc">RC Book</option>
                      <option value="license">Driving Licence</option>
                      <option value="permit">Permit Copy</option>
                    </select>
                    <label className="btn-primary py-1.5 px-3 text-xs cursor-pointer">
                      {ocrLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Upload className="h-3.5 w-3.5 text-auto-400" />
                      )}
                      {ocrLoading ? 'Extracting…' : 'Scan Document'}
                      <input
                        type="file"
                        accept=".jpg,.jpeg,.png,.webp"
                        className="hidden"
                        disabled={ocrLoading}
                        onChange={handleGeminiOcr}
                      />
                    </label>
                  </div>
                </div>
                {ocrNotice && (
                  <p
                    className={`rounded-xl border px-3 py-2 text-[11px] font-medium ${
                      ocrNotice.tone === 'emerald'
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                        : 'border-amber-200 bg-amber-50 text-amber-900'
                    }`}
                  >
                    {ocrNotice.text}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="label-text">Vehicle Registration No. *</label>
                  <input
                    required
                    value={form.vehicle_reg_number}
                    onChange={(e) => setForm((p) => ({ ...p, vehicle_reg_number: e.target.value.toUpperCase() }))}
                    placeholder="KA-14-F-1234"
                    className="input-field font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="label-text">Home Auto Stand *</label>
                  <select required value={form.home_stand_id} onChange={update('home_stand_id')} className="input-field">
                    <option value="">Select stand…</option>
                    {stands.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name} {st.area ? `(${st.area})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label-text">Vehicle Type</label>
                  <select value={form.vehicle_type} onChange={update('vehicle_type')} className="input-field">
                    <option>Auto-Rickshaw (3-Wheeler)</option>
                    <option>Electric E-Auto</option>
                    <option>CNG Passenger Auto</option>
                    <option>Prepaid Taxi Auto</option>
                  </select>
                </div>
                <div>
                  <label className="label-text">Fuel Type</label>
                  <select value={form.fuel_type} onChange={update('fuel_type')} className="input-field">
                    <option>LPG</option>
                    <option>CNG</option>
                    <option>Electric</option>
                    <option>Petrol</option>
                  </select>
                </div>
                <div>
                  <label className="label-text">Chassis Number</label>
                  <input value={form.chassis_no} onChange={update('chassis_no')} placeholder="Optional demo chassis no." className="input-field font-mono" />
                </div>
                <div>
                  <label className="label-text">Permit Number *</label>
                  <input required value={form.permit_number} onChange={update('permit_number')} placeholder="SMG-PRM-2026-0099" className="input-field font-mono" />
                </div>
                <div>
                  <label className="label-text">Permit Valid Until *</label>
                  <input required type="date" value={form.permit_expiry} onChange={update('permit_expiry')} className="input-field" />
                </div>
                <div>
                  <label className="label-text">Insurance Valid Until</label>
                  <input type="date" value={form.insurance_expiry} onChange={update('insurance_expiry')} className="input-field" />
                </div>
                <div>
                  <label className="label-text">Fitness Certificate (FC) Expiry</label>
                  <input type="date" value={form.fc_expiry} onChange={update('fc_expiry')} className="input-field" />
                </div>
                <div>
                  <label className="label-text">Seating Capacity</label>
                  <input type="number" min={1} max={6} value={form.seating_capacity} onChange={update('seating_capacity')} className="input-field" />
                </div>
              </div>

              <div className="flex flex-wrap justify-between gap-3 pt-4 border-t border-slate-100">
                <button type="button" onClick={() => setStep(1)} className="btn-secondary">
                  <ArrowLeft className="h-4 w-4" />
                  Back
                </button>
                <button type="submit" disabled={submitting} className="btn-amber px-6">
                  {submitting ? 'Submitting Application…' : 'Submit Registration'}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </form>
          )}

          {/* STEP 3 */}
          {step === 3 && (
            <div className="space-y-6">
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-950">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="h-6 w-6 shrink-0 text-emerald-600 mt-0.5" />
                  <div>
                    <h2 className="text-base font-extrabold">Registration Submitted Successfully!</h2>
                    <p className="mt-1 text-sm text-emerald-900">
                      Driver Code:{' '}
                      <strong className="font-mono">{created?.driver?.driver_code || 'Assigned'}</strong> • Vehicle:{' '}
                      <strong className="font-mono">{created?.vehicle?.reg_number || form.vehicle_reg_number}</strong>
                    </p>
                    <p className="mt-1 text-xs text-emerald-800">
                      Current status is <strong>PENDING</strong>. Traffic Police will verify your documents and activate your QR code.
                    </p>
                  </div>
                </div>
              </div>

              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Optional: Upload Verification Documents Now
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Supported formats: JPG, PNG, WEBP, PDF (max 5 MB each). Stored securely outside public directories.
                </p>

                <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[
                    { key: 'photo', label: 'Driver Portrait Photo', ownerType: 'driver', docType: 'photo' },
                    { key: 'license', label: 'Driving Licence Copy', ownerType: 'driver', docType: 'license' },
                    { key: 'rc', label: 'Vehicle RC Book', ownerType: 'vehicle', docType: 'rc' },
                    { key: 'permit', label: 'Permit / Insurance Copy', ownerType: 'vehicle', docType: 'permit' },
                  ].map((doc) => {
                    const state = uploads[doc.key];
                    return (
                      <label
                        key={doc.key}
                        className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3.5 transition hover:border-navy-600 hover:bg-navy-50/30"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-800">{doc.label}</p>
                          <p className="text-[11px] truncate text-slate-500">
                            {state?.status === 'uploading' && 'Uploading…'}
                            {state?.status === 'done' && `Uploaded: ${state.name}`}
                            {state?.status === 'error' && `Error: ${state.name}`}
                            {!state && 'Click to choose file'}
                          </p>
                        </div>
                        {state?.status === 'done' ? (
                          <FileCheck2 className="h-5 w-5 shrink-0 text-emerald-600" />
                        ) : (
                          <Upload className="h-5 w-5 shrink-0 text-slate-400" />
                        )}
                        <input
                          type="file"
                          accept=".jpg,.jpeg,.png,.webp,.pdf"
                          className="hidden"
                          onChange={(e) =>
                            handleDocUpload(doc.key, doc.ownerType, doc.docType, e.target.files?.[0])
                          }
                        />
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => navigate('/driver/qr')}
                  className="btn-secondary"
                >
                  View My QR Card
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/driver')}
                  className="btn-primary px-6"
                >
                  Go to Driver Dashboard
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
