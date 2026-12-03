import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  LogIn,
  LogOut,
  ShieldAlert,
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
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualToken, setManualToken] = useState('');
  const [processing, setProcessing] = useState(false);
  const [lastResult, setLastResult] = useState<{
    ok: boolean;
    scanResult: string;
    message: string;
    passNumber?: string;
    isLateReturn?: boolean;
  } | null>(null);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const lastScannedRef = useRef<{ code: string; time: number }>({ code: '', time: 0 });
  const scannerElementId = 'campusgate-qr-reader';

  const stopCamera = async () => {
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
    setCameraActive(false);
  };

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, []);

  const handleVerifyPayload = async (rawPayload: string) => {
    if (!isOnline) {
      setLastResult({
        ok: false,
        scanResult: 'offline_blocked',
        message:
          'Device is offline. Online verification against Firebase is strictly required.',
      });
      return;
    }
    if (!rawPayload.trim()) return;
    setProcessing(true);
    try {
      const res = await verifyAndRecordGateScan({
        qrPayload: rawPayload.trim(),
        mode: scanMode,
        guardUid,
        guardName,
        guardEmail,
        lateReturnGraceMinutes,
      });
      setLastResult(res);
    } catch (err) {
      setLastResult({
        ok: false,
        scanResult: 'rejected_error',
        message: err instanceof Error ? err.message : 'Verification failed.',
      });
    } finally {
      setProcessing(false);
    }
  };

  const startCamera = async () => {
    setCameraError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError(
        'Camera API unavailable in this browser context. Use HTTPS / Android Chrome or enter token manually.'
      );
      return;
    }
    try {
      const qr = new Html5Qrcode(scannerElementId);
      scannerRef.current = qr;
      await qr.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        (decodedText) => {
          const now = Date.now();
          if (
            decodedText === lastScannedRef.current.code &&
            now - lastScannedRef.current.time < 3500
          ) {
            return;
          }
          lastScannedRef.current = { code: decodedText, time: now };
          void handleVerifyPayload(decodedText);
        },
        () => {
          // frame decode miss is normal
        }
      );
      setCameraActive(true);
    } catch (err) {
      setCameraError(
        err instanceof Error
          ? `Camera permission or hardware error: ${err.message}`
          : 'Unable to access rear camera.'
      );
      setCameraActive(false);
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
        <div className="lg:col-span-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
                Campus Gate QR Scanner
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Online server-verified exit &amp; return verification
              </p>
            </div>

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

          <div className="rounded-xl overflow-hidden bg-slate-950 border border-slate-800 min-h-[260px] flex flex-col items-center justify-center relative">
            <div id={scannerElementId} className="w-full" />
            {!cameraActive && (
              <div className="p-6 text-center space-y-3">
                <Camera className="w-10 h-10 text-slate-400 mx-auto" />
                <p className="text-sm text-slate-300">
                  Start rear camera to scan student QR pass on Android
                </p>
                <button
                  type="button"
                  disabled={!isOnline}
                  onClick={() => void startCamera()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium disabled:opacity-50 min-h-[44px]"
                >
                  <Camera className="w-4 h-4" />
                  Enable Camera Scanner
                </button>
              </div>
            )}
          </div>

          {cameraActive && (
            <button
              type="button"
              onClick={() => void stopCamera()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[44px]"
            >
              <CameraOff className="w-4 h-4" />
              Stop Camera
            </button>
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
              className={`rounded-xl border p-4 space-y-1 ${
                lastResult.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950 dark:bg-emerald-950/30 dark:border-emerald-800 dark:text-emerald-100'
                  : 'bg-red-50 border-red-200 text-red-950 dark:bg-red-950/30 dark:border-red-800 dark:text-red-100'
              }`}
            >
              <div className="flex items-center gap-2 font-semibold text-sm">
                {lastResult.ok ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                ) : (
                  <ShieldAlert className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0" />
                )}
                <span>{lastResult.ok ? 'Verified Gate Operation' : 'Scan Rejected'}</span>
              </div>
              <p className="text-sm">{lastResult.message}</p>
              <p className="text-xs font-mono opacity-80">
                Code: {lastResult.scanResult}
                {lastResult.passNumber ? ` · ${lastResult.passNumber}` : ''}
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
