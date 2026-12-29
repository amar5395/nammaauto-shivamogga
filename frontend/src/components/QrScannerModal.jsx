/**
 * QrScannerModal props:
 * - open: boolean
 * - onClose: () => void
 * - onScan: (token: string) => void  (receives extracted opaque QR token!)
 * - title?: string
 */
import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, Upload, Keyboard, AlertCircle, StopCircle } from 'lucide-react';
import Modal from './Modal';

export function extractQrToken(rawText) {
  const cleaned = String(rawText || '').trim();
  if (!cleaned) return '';
  // If QR encodes a URL like http://.../verify/TOKEN or /verify/TOKEN
  const match = cleaned.match(/\/verify\/([A-Za-z0-9_-]+)/i);
  if (match) return match[1];
  // Otherwise treat raw text as token
  return cleaned.replace(/^#/, '');
}

export default function QrScannerModal({
  open,
  onClose,
  onScan,
  title = 'Scan Auto or Driver QR Code',
}) {
  const [mode, setMode] = useState('camera'); // camera | upload | manual
  const [cameraActive, setCameraActive] = useState(false);
  const [manualToken, setManualToken] = useState('');
  const [error, setError] = useState('');
  const [scanningFile, setScanningFile] = useState(false);
  const scannerRef = useRef(null);
  const containerId = 'nammaauto-qr-reader';

  const stopCamera = async () => {
    if (scannerRef.current) {
      try {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop();
        }
        await scannerRef.current.clear();
      } catch {
        // ignore cleanup errors
      }
      scannerRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (!open) {
      stopCamera();
      setError('');
      return undefined;
    }
    return () => {
      stopCamera();
    };
  }, [open]);

  const handleDecoded = async (decodedText) => {
    const token = extractQrToken(decodedText);
    if (!token) {
      setError('QR code did not contain a valid verification token.');
      return;
    }
    await stopCamera();
    if (onScan) onScan(token);
    if (onClose) onClose();
  };

  const startCamera = async () => {
    setError('');
    try {
      await stopCamera();
      const scanner = new Html5Qrcode(containerId);
      scannerRef.current = scanner;
      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 230, height: 230 } },
        (decoded) => handleDecoded(decoded),
        () => {}
      );
      setCameraActive(true);
    } catch (err) {
      setError(
        err?.message ||
          'Camera access is unavailable. You can upload a QR image or enter the token manually.'
      );
      setCameraActive(false);
    }
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setScanningFile(true);
    try {
      const tempId = `${containerId}-file`;
      const scanner = new Html5Qrcode(tempId);
      const decoded = await scanner.scanFile(file, true);
      scanner.clear();
      await handleDecoded(decoded);
    } catch {
      setError('Could not read a QR code from that image. Please try a clearer image or manual token.');
    } finally {
      setScanningFile(false);
      e.target.value = '';
    }
  };

  const handleManualSubmit = (e) => {
    e.preventDefault();
    const token = extractQrToken(manualToken);
    if (!token) {
      setError('Please enter a QR token or verification link.');
      return;
    }
    handleDecoded(token);
  };

  return (
    <Modal open={open} onClose={onClose} title={title} subtitle="No personal data is stored inside the QR code — only an opaque verification token." size="md">
      <div className="space-y-4">
        {/* Mode Switcher */}
        <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-100 p-1">
          {[
            { id: 'camera', label: 'Camera', icon: Camera },
            { id: 'upload', label: 'Upload Image', icon: Upload },
            { id: 'manual', label: 'Enter Token', icon: Keyboard },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = mode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={async () => {
                  if (tab.id !== 'camera') await stopCamera();
                  setError('');
                  setMode(tab.id);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                  active
                    ? 'bg-white text-navy-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <span>{error}</span>
          </div>
        )}

        {/* Camera Panel */}
        <div className={mode === 'camera' ? 'block space-y-3' : 'hidden'}>
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-navy-950/95 min-h-[240px] flex items-center justify-center relative">
            <div id={containerId} className="w-full" />
            {!cameraActive && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-white">
                <Camera className="h-10 w-10 text-auto-400" />
                <p className="mt-2 text-sm font-semibold">Point your camera at the auto QR sticker</p>
                <p className="mt-1 text-xs text-slate-300">Works with both Driver ID Card &amp; Vehicle Sticker</p>
                <button type="button" onClick={startCamera} className="btn-amber mt-4">
                  <Camera className="h-4 w-4" />
                  Start Camera Scan
                </button>
              </div>
            )}
          </div>
          {cameraActive && (
            <button type="button" onClick={stopCamera} className="btn-secondary w-full">
              <StopCircle className="h-4 w-4 text-red-600" />
              Stop Camera
            </button>
          )}
        </div>

        {/* Hidden container for file scan */}
        <div id={`${containerId}-file`} className="hidden" />

        {/* Upload Image Panel */}
        {mode === 'upload' && (
          <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 px-6 py-10 text-center transition hover:border-navy-600 hover:bg-navy-50/30">
            <Upload className="h-9 w-9 text-navy-700" />
            <p className="mt-3 text-sm font-semibold text-slate-800">
              {scanningFile ? 'Reading QR code…' : 'Click to upload a QR code photo or screenshot'}
            </p>
            <p className="mt-1 text-xs text-slate-500">Supports PNG, JPG, WEBP</p>
            <input
              type="file"
              accept="image/*"
              onChange={handleFileUpload}
              className="hidden"
              disabled={scanningFile}
            />
          </label>
        )}

        {/* Manual Input Panel */}
        {mode === 'manual' && (
          <form onSubmit={handleManualSubmit} className="space-y-3">
            <div>
              <label htmlFor="manual-qr-token" className="label-text">
                QR Token or Verification URL
              </label>
              <input
                id="manual-qr-token"
                type="text"
                value={manualToken}
                onChange={(e) => setManualToken(e.target.value)}
                placeholder="e.g. drv-tok-4821 or /verify/..."
                className="input-field"
                autoFocus
              />
            </div>
            <button type="submit" className="btn-primary w-full">
              Verify Token
            </button>
          </form>
        )}
      </div>
    </Modal>
  );
}
