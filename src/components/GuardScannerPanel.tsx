import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Flashlight,
  ImageUp,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldAlert,
  Volume2,
  VolumeX,
  WifiOff,
} from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { verifyAndRecordGateScan } from '../services/gatePassService';
import type { GateMovement, GatePassRequest } from '../types/campusgate';
import { formatTimestamp } from './StatusText';

interface GuardScannerPanelProps {
  guardUid: string;
  guardName: string;
  guardEmail: string;
  gatePasses: GatePassRequest[];
  movements: GateMovement[];
  lateReturnGraceMinutes?: number;
}

interface CameraOption {
  id: string;
  label: string;
}

function playFeedbackTone(ok: boolean, enabled: boolean) {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = ok ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(ok ? 880 : 280, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (ok ? 0.16 : 0.3));
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (ok ? 0.17 : 0.31));
    setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 450);
  } catch {
    // Ignore audio context restrictions
  }
}

function formatScanError(err: unknown): string {
  if (!(err instanceof Error)) return 'Verification failed.';
  try {
    const parsed = JSON.parse(err.message) as { error?: string };
    if (parsed && typeof parsed.error === 'string') return parsed.error;
  } catch {
    // Plain error message
  }
  return err.message || 'Verification failed.';
}

export const GuardScannerPanel: React.FC<GuardScannerPanelProps> = ({
  guardUid,
  guardName,
  guardEmail,
  gatePasses,
  movements,
  lateReturnGraceMinutes = 15,
}) => {
  const isOnline = useOnlineStatus();
  const [scanMode, setScanMode] = useState<'auto' | 'exit' | 'return'>('auto');
  const [cameras, setCameras] = useState<CameraOption[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [cameraActive, setCameraActive] = useState(false);
  const [startingCamera, setStartingCamera] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [manualToken, setManualToken] = useState('');
  const [processing, setProcessing] = useState(false);
  const [lastResult, setLastResult] = useState<{
    ok: boolean;
    scanResult: string;
    message: string;
    studentName?: string;
    rollNumber?: string;
    passNumber?: string;
    isLateReturn?: boolean;
  } | null>(null);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const processingRef = useRef(false);
  const scanModeRef = useRef(scanMode);
  const soundEnabledRef = useRef(soundEnabled);
  const isOnlineRef = useRef(isOnline);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastScannedRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });

  const scannerElementId = 'campusgate-qr-reader';
  const fileScannerElementId = 'campusgate-qr-file-reader';

  useEffect(() => {
    scanModeRef.current = scanMode;
  }, [scanMode]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    isOnlineRef.current = isOnline;
  }, [isOnline]);

  const stopCamera = useCallback(async () => {
    if (scannerRef.current) {
      try {
        if (scannerRef.current.isScanning) {
          await scannerRef.current.stop();
        }
        scannerRef.current.clear();
      } catch {
        // ignore cleanup error
      }
      scannerRef.current = null;
    }
    setTorchSupported(false);
    setTorchOn(false);
    setCameraActive(false);
  }, []);

  useEffect(() => {
    let mounted = true;
    if (typeof navigator !== 'undefined' && navigator.mediaDevices) {
      Html5Qrcode.getCameras()
        .then((devices) => {
          if (!mounted || !devices.length) return;
          const mapped = devices.map((d, idx) => ({
            id: d.id,
            label: d.label || `Camera ${idx + 1}`,
          }));
          setCameras(mapped);
          const rear = mapped.find((d) => /back|rear|environment/i.test(d.label));
          setSelectedCameraId((prev) => prev || rear?.id || mapped[0].id);
        })
        .catch(() => {
          // Camera labels may stay hidden until permission is granted
        });
    }
    return () => {
      mounted = false;
      void stopCamera();
    };
  }, [stopCamera]);

  const handleVerifyPayload = useCallback(
    async (rawPayload: string) => {
      if (!isOnlineRef.current) {
        setLastResult({
          ok: false,
          scanResult: 'offline_blocked',
          message:
            'Device is offline. Online verification against Firebase is strictly required.',
        });
        playFeedbackTone(false, soundEnabledRef.current);
        return;
      }
      const trimmed = rawPayload.trim();
      if (!trimmed || processingRef.current) return;

      processingRef.current = true;
      setProcessing(true);
      try {
        const res = await verifyAndRecordGateScan({
          qrPayload: trimmed,
          mode: scanModeRef.current,
          guardUid,
          guardName,
          guardEmail,
          lateReturnGraceMinutes,
        });
        setLastResult(res);
        playFeedbackTone(res.ok, soundEnabledRef.current);
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          navigator.vibrate?.(res.ok ? [80] : [120, 60, 120]);
        }
      } catch (err) {
        setLastResult({
          ok: false,
          scanResult: 'rejected_error',
          message: formatScanError(err),
        });
        playFeedbackTone(false, soundEnabledRef.current);
      } finally {
        processingRef.current = false;
        setProcessing(false);
      }
    },
    [guardEmail, guardName, guardUid, lateReturnGraceMinutes]
  );

  const startCameraWithTarget = async (preferredCameraId?: string) => {
    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        'Live camera API is unavailable in this browser context. Use Scan QR Image or manual token entry below.'
      );
      return;
    }

    setStartingCamera(true);
    await stopCamera();

    try {
      const qr = new Html5Qrcode(scannerElementId, {
        formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
        useBarCodeDetectorIfSupported: true,
        verbose: false,
      });
      scannerRef.current = qr;

      const scanConfig = {
        fps: 12,
        qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
          const minDim = Math.max(100, Math.min(viewfinderWidth, viewfinderHeight));
          const edge = Math.min(260, Math.max(120, Math.floor(minDim * 0.72)), minDim - 12);
          return { width: edge, height: edge };
        },
      };

      const onDecoded = (decodedText: string) => {
        const now = Date.now();
        if (
          processingRef.current ||
          (decodedText === lastScannedRef.current.code && now - lastScannedRef.current.time < 3500)
        ) {
          return;
        }
        lastScannedRef.current = { code: decodedText, time: now };
        void handleVerifyPayload(decodedText);
      };

      const targets: Array<string | MediaTrackConstraints> = [];
      const activeCamId = preferredCameraId || selectedCameraId;
      if (activeCamId) {
        targets.push(activeCamId);
      }
      targets.push({ facingMode: 'environment' });
      targets.push({ facingMode: { ideal: 'environment' } });
      targets.push({ facingMode: 'user' });

      let started = false;
      let lastErr: unknown = null;
      for (const target of targets) {
        try {
          await qr.start(target, scanConfig, onDecoded, () => undefined);
          started = true;
          break;
        } catch (err) {
          lastErr = err;
        }
      }

      if (!started) {
        scannerRef.current = null;
        throw lastErr instanceof Error ? lastErr : new Error('Unable to start device camera.');
      }

      setCameraActive(true);

      // Refresh labeled camera devices now that camera permission has been granted
      Html5Qrcode.getCameras()
        .then((devices) => {
          if (!devices.length) return;
          const mapped = devices.map((d, idx) => ({
            id: d.id,
            label: d.label || `Camera ${idx + 1}`,
          }));
          setCameras(mapped);
          if (!activeCamId) {
            const rear = mapped.find((d) => /back|rear|environment/i.test(d.label));
            setSelectedCameraId(rear?.id || mapped[0].id);
          }
        })
        .catch(() => undefined);

      try {
        const capabilities = qr.getRunningTrackCameraCapabilities();
        setTorchSupported(capabilities.torchFeature().isSupported());
      } catch {
        setTorchSupported(false);
      }
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : 'Unable to access camera.';
      setCameraError(
        rawMsg.toLowerCase().includes('permission') || rawMsg.toLowerCase().includes('notallowed')
          ? 'Camera access was blocked. Allow camera permission in browser settings, or use Scan QR Image / manual token.'
          : `Camera unavailable: ${rawMsg}`
      );
      setCameraActive(false);
    } finally {
      setStartingCamera(false);
    }
  };

  const handleSwitchCamera = async (nextCameraId: string) => {
    setSelectedCameraId(nextCameraId);
    if (cameraActive) {
      await startCameraWithTarget(nextCameraId);
    }
  };

  const handleToggleTorch = async () => {
    if (!scannerRef.current || !torchSupported) return;
    try {
      const next = !torchOn;
      await scannerRef.current.getRunningTrackCameraCapabilities().torchFeature().apply(next);
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  const handleScanImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCameraError(null);
    const fileScanner = new Html5Qrcode(fileScannerElementId, {
      formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
      useBarCodeDetectorIfSupported: true,
      verbose: false,
    });
    try {
      const decodedText = await fileScanner.scanFile(file, false);
      lastScannedRef.current = { code: decodedText, time: Date.now() };
      await handleVerifyPayload(decodedText);
    } catch {
      setLastResult({
        ok: false,
        scanResult: 'rejected_invalid',
        message: 'No valid QR code was detected in the selected image. Try a clearer photo.',
      });
      playFeedbackTone(false, soundEnabledRef.current);
    } finally {
      try {
        fileScanner.clear();
      } catch {
        // ignore cleanup
      }
    }
  };

  const studentsOutside = gatePasses.filter((p) => p.status === 'exited');
  const recentMovements = [...movements]
    .sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0))
    .slice(0, 15);
  const invalidAlerts = recentMovements.filter((m) => m.movementType === 'invalid_attempt');

  return (
    <div className="space-y-6">
      {!isOnline && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-800 p-4 flex items-center gap-3 text-amber-900 dark:text-amber-200">
          <WifiOff className="w-5 h-5 shrink-0" />
          <p className="text-sm font-medium">
            Network offline: Live QR gate verification is disabled. Never approve cached QR passes offline.
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Scanner Column */}
        <div className="lg:col-span-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                Campus Gate QR Scanner
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Instant camera verification · Auto exit &amp; return check
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSoundEnabled((v) => !v)}
                aria-label={soundEnabled ? 'Mute scan beep' : 'Enable scan beep'}
                title={soundEnabled ? 'Mute scan beep' : 'Enable scan beep'}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>

              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                {(['auto', 'exit', 'return'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setScanMode(mode)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap min-h-[36px] ${
                      scanMode === mode
                        ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
                    }`}
                  >
                    {mode === 'auto' ? 'Auto Detect' : mode === 'exit' ? 'Exit Only' : 'Return Only'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {cameras.length > 0 && (
            <div className="flex items-center gap-2">
              <label
                htmlFor="guard-camera-select"
                className="text-xs font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap"
              >
                Camera:
              </label>
              <select
                id="guard-camera-select"
                value={selectedCameraId}
                onChange={(e) => void handleSwitchCamera(e.target.value)}
                className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-white min-h-[36px]"
              >
                {cameras.map((cam) => (
                  <option key={cam.id} value={cam.id}>
                    {cam.label}
                  </option>
                ))}
              </select>
              {cameras.length > 1 && cameraActive && (
                <button
                  type="button"
                  onClick={() => {
                    const idx = cameras.findIndex((c) => c.id === selectedCameraId);
                    const next = cameras[(idx + 1) % cameras.length];
                    if (next) void handleSwitchCamera(next.id);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[36px]"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Switch
                </button>
              )}
            </div>
          )}

          <div className="rounded-xl overflow-hidden bg-slate-950 border border-slate-800 min-h-[280px] flex flex-col items-center justify-center relative">
            <div id={scannerElementId} className="w-full" />
            <div id={fileScannerElementId} className="hidden" />
            {!cameraActive && (
              <div className="p-6 text-center space-y-3">
                <Camera className="w-10 h-10 text-slate-400 mx-auto" />
                <p className="text-sm text-slate-300">
                  Point your device camera at the student&apos;s digital QR gate pass for instant verification
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    disabled={!isOnline || startingCamera}
                    onClick={() => void startCameraWithTarget()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium disabled:opacity-50 min-h-[44px]"
                  >
                    <Camera className="w-4 h-4" />
                    {startingCamera ? 'Starting Camera...' : 'Start Camera Scanner'}
                  </button>
                  <button
                    type="button"
                    disabled={!isOnline || processing}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 text-sm font-medium disabled:opacity-50 min-h-[44px]"
                  >
                    <ImageUp className="w-4 h-4" />
                    Scan QR Photo
                  </button>
                </div>
              </div>
            )}
            {cameraActive && (
              <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between pointer-events-none">
                <span className="px-2.5 py-1 rounded-md bg-slate-950/75 text-emerald-300 text-[11px] font-medium backdrop-blur-xs">
                  {processing ? 'Verifying pass...' : 'Camera active · Aim at QR code'}
                </span>
              </div>
            )}
          </div>

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={(e) => void handleScanImageFile(e)}
            className="hidden"
          />

          {cameraActive && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void stopCamera()}
                className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[44px]"
              >
                <CameraOff className="w-4 h-4" />
                Stop Camera
              </button>
              {torchSupported && (
                <button
                  type="button"
                  onClick={() => void handleToggleTorch()}
                  className={`inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border text-sm font-medium min-h-[44px] ${
                    torchOn
                      ? 'border-amber-400 bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Flashlight className="w-4 h-4" />
                  {torchOn ? 'Flash On' : 'Flash'}
                </button>
              )}
              <button
                type="button"
                disabled={!isOnline || processing}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[44px]"
              >
                <ImageUp className="w-4 h-4" />
                Photo
              </button>
            </div>
          )}

          {cameraError && (
            <p className="text-xs text-amber-700 dark:text-amber-400">{cameraError}</p>
          )}

          {/* Fallback / Manual Opaque Token Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleVerifyPayload(manualToken);
            }}
            className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2"
          >
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300">
              Manual Token Verification (Fallback)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={manualToken}
                onChange={(e) => setManualToken(e.target.value)}
                placeholder="Paste CG1.<tokenId>.<opaqueSecret>"
                className="flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-slate-400 min-h-[44px]"
              />
              <button
                type="submit"
                disabled={processing || !isOnline || !manualToken.trim()}
                className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap min-h-[44px]"
              >
                {processing ? 'Verifying...' : 'Verify Pass'}
              </button>
            </div>
          </form>

          {lastResult && (
            <div
              role="status"
              className={`rounded-xl border p-4 space-y-1.5 ${
                lastResult.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950 dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-100'
                  : 'bg-red-50 border-red-200 text-red-950 dark:bg-red-950/30 dark:border-red-800 dark:text-red-100'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-semibold text-sm">
                  {lastResult.ok ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <ShieldAlert className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0" />
                  )}
                  <span>{lastResult.ok ? 'Verified Gate Operation' : 'Scan Rejected'}</span>
                </div>
                {lastResult.passNumber && (
                  <span className="text-xs font-mono opacity-80">{lastResult.passNumber}</span>
                )}
              </div>
              <p className="text-sm font-medium">{lastResult.message}</p>
              <p className="text-xs font-mono opacity-80">
                Code: {lastResult.scanResult}
                {lastResult.studentName ? ` · ${lastResult.studentName}` : ''}
                {lastResult.rollNumber ? ` (${lastResult.rollNumber})` : ''}
              </p>
            </div>
          )}
        </div>

        {/* Live Gate Queue & Movement Lists */}
        <div className="lg:col-span-6 space-y-6">
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Students Currently Outside ({studentsOutside.length})
              </h3>
              <span className="text-xs text-slate-500">Awaiting Return Scan</span>
            </div>
            {studentsOutside.length === 0 ? (
              <p className="text-sm text-slate-500 py-4">
                All approved students are currently inside campus.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {studentsOutside.map((p) => (
                  <div key={p.id} className="py-3 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-slate-900 dark:text-white">
                        {p.studentName} · <span className="font-mono">{p.rollNumber}</span>
                      </p>
                      <p className="text-xs text-slate-500">
                        {p.passNumber} · Sem {p.semesterNumber} Div {p.divisionName} · Due{' '}
                        {formatTimestamp(p.expectedReturnAt)}
                      </p>
                    </div>
                    <span className="text-xs font-medium text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                      Outside
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Recent Exits, Returns &amp; Alerts
              </h3>
              {invalidAlerts.length > 0 && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-red-600 dark:text-red-400">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {invalidAlerts.length} Invalid Attempts
                </span>
              )}
            </div>
            {recentMovements.length === 0 ? (
              <p className="text-sm text-slate-500 py-4">No gate movements recorded yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[340px] overflow-y-auto">
                {recentMovements.map((m) => (
                  <div key={m.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {m.movementType === 'exit' && (
                        <LogOut className="w-4 h-4 text-indigo-600 shrink-0" />
                      )}
                      {m.movementType === 'return' && (
                        <LogIn className="w-4 h-4 text-emerald-600 shrink-0" />
                      )}
                      {m.movementType === 'invalid_attempt' && (
                        <ShieldAlert className="w-4 h-4 text-red-600 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                          {m.studentName ? `${m.studentName} (${m.rollNumber})` : 'Unverified Token'}
                        </p>
                        <p className="text-xs text-slate-500 truncate">
                          {m.scanResult}
                          {m.isLateReturn ? ' · LATE RETURN' : ''}
                          {m.remarks ? ` · ${m.remarks}` : ''}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-mono text-slate-500 tabular-nums whitespace-nowrap">
                      {formatTimestamp(m.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
