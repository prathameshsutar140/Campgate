import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { RefreshCw, ShieldCheck, X } from 'lucide-react';
import { loadEphemeralQrSecret } from '../lib/crypto';
import { rotateStudentQrToken } from '../services/gatePassService';
import type { GatePassRequest } from '../types/campusgate';

interface QrPassModalProps {
  pass: GatePassRequest;
  studentUid: string;
  studentEmail: string;
  canRotate: boolean;
  onClose: () => void;
}

export const QrPassModal: React.FC<QrPassModalProps> = ({
  pass,
  studentUid,
  studentEmail,
  canRotate,
  onClose,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [payload, setPayload] = useState<string | null>(() => loadEphemeralQrSecret(pass.id));
  const [rotating, setRotating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    if (!payload) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(payload, {
      width: 280,
      margin: 2,
      color: { dark: '#0F172A', light: '#FFFFFF' },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setError('Failed to render QR matrix.');
      });
    return () => {
      active = false;
    };
  }, [payload]);

  const handleMintOrRotate = async () => {
    if (!pass.qrTokenId) return;
    setRotating(true);
    setError(null);
    try {
      const freshPayload = await rotateStudentQrToken({
        passId: pass.id,
        tokenId: pass.qrTokenId,
        studentUid,
        studentEmail,
      });
      setPayload(freshPayload);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to refresh QR token.');
    } finally {
      setRotating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
              {pass.passNumber} · Sem {pass.semesterNumber} Div {pass.divisionName}
            </p>
            <h3 className="text-lg font-semibold text-slate-900 dark:text-white mt-0.5">
              Digital Gate Pass QR
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR dialog"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-5 flex flex-col items-center justify-center text-center space-y-3">
          {qrDataUrl ? (
            <>
              <div className="bg-white p-3 rounded-xl border border-slate-200">
                <img
                  src={qrDataUrl}
                  alt="Opaque CampusGate QR Code"
                  className="w-56 h-56 object-contain"
                />
              </div>
              <div className="flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                <ShieldCheck className="w-4 h-4" />
                <span>Opaque cryptographic token · Zero personal data in QR</span>
              </div>
              <p className="text-[11px] font-mono text-slate-500 break-all select-all">
                {payload}
              </p>
            </>
          ) : (
            <div className="py-6 space-y-3">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                For security, QR tokens are stored only as cryptographic hashes in Firestore.
                {canRotate
                  ? ' Activate your device QR token below before approaching the campus gate.'
                  : ' Open this pass on the device that confirmed it, or ask the student to activate their QR token.'}
              </p>
            </div>
          )}
        </div>

        {error && (
          <p className="text-xs text-red-600 dark:text-red-400">{error}</p>
        )}

        <div className="flex items-center justify-between gap-3 pt-1">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Status: <span className="font-medium text-slate-800 dark:text-slate-200">{pass.status}</span>
          </div>
          {canRotate && pass.status === 'approved_qr_ready' && pass.qrTokenId && (
            <button
              type="button"
              disabled={rotating}
              onClick={() => void handleMintOrRotate()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:bg-slate-800 dark:hover:bg-slate-200 disabled:opacity-50 min-h-[40px]"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${rotating ? 'animate-spin' : ''}`} />
              {qrDataUrl ? 'Rotate QR Token' : 'Activate QR on Device'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
