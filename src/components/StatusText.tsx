import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  LogOut,
  QrCode,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import type { GatePassStatus } from '../types/campusgate';

const STATUS_META: Record<
  GatePassStatus,
  { label: string; toneClass: string; Icon: React.FC<{ className?: string }> }
> = {
  pending_teacher: {
    label: 'Awaiting Class Teacher',
    toneClass: 'text-amber-700 dark:text-amber-400',
    Icon: Clock,
  },
  pending_hod: {
    label: 'Awaiting HOD',
    toneClass: 'text-amber-700 dark:text-amber-400',
    Icon: Clock,
  },
  pending_guardian: {
    label: 'Awaiting Guardian',
    toneClass: 'text-blue-700 dark:text-blue-400',
    Icon: Clock,
  },
  approved_qr_ready: {
    label: 'QR Pass Ready',
    toneClass: 'text-emerald-700 dark:text-emerald-400',
    Icon: QrCode,
  },
  exited: {
    label: 'Currently Outside',
    toneClass: 'text-indigo-700 dark:text-indigo-400',
    Icon: LogOut,
  },
  completed: {
    label: 'Returned · Completed',
    toneClass: 'text-emerald-700 dark:text-emerald-400',
    Icon: CheckCircle2,
  },
  rejected: {
    label: 'Rejected',
    toneClass: 'text-red-700 dark:text-red-400',
    Icon: XCircle,
  },
  revoked: {
    label: 'Revoked',
    toneClass: 'text-red-700 dark:text-red-400',
    Icon: ShieldAlert,
  },
  expired: {
    label: 'Expired',
    toneClass: 'text-slate-600 dark:text-slate-400',
    Icon: AlertCircle,
  },
};

export const StatusLabel: React.FC<{ status: GatePassStatus }> = ({ status }) => {
  const meta = STATUS_META[status] || STATUS_META.pending_teacher;
  const Icon = meta.Icon;
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${meta.toneClass}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{meta.label}</span>
    </span>
  );
};

export function formatTimestamp(ts: { toDate?: () => Date } | null | undefined): string {
  if (!ts || typeof ts.toDate !== 'function') return '—';
  const d = ts.toDate();
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
