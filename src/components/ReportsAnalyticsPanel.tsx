import React, { useMemo, useState } from 'react';
import Papa from 'papaparse';
import { Download } from 'lucide-react';
import type {
  GateMovement,
  GatePassRequest,
  SemesterNumber,
  UserRole,
} from '../types/campusgate';
import { formatTimestamp, StatusLabel } from './StatusText';

interface ReportsAnalyticsPanelProps {
  role: UserRole;
  gatePasses: GatePassRequest[];
  movements: GateMovement[];
}

export const ReportsAnalyticsPanel: React.FC<ReportsAnalyticsPanelProps> = ({
  role,
  gatePasses,
  movements,
}) => {
  const [periodFilter, setPeriodFilter] = useState<'today' | 'week' | 'month' | 'all'>('all');
  const [semFilter, setSemFilter] = useState<string>('all');
  const [divFilter, setDivFilter] = useState<string>('all');

  const canExport = role === 'super_admin' || role === 'hod' || role === 'class_teacher';

  const filteredPasses = useMemo(() => {
    const now = Date.now();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    return gatePasses.filter((p) => {
      if (semFilter !== 'all' && p.semesterNumber !== Number(semFilter)) return false;
      if (divFilter !== 'all' && p.divisionName !== divFilter) return false;
      const ms = p.createdAt?.toMillis?.() || 0;
      if (periodFilter === 'today' && ms < startOfToday.getTime()) return false;
      if (periodFilter === 'week' && ms < now - 7 * 24 * 60 * 60 * 1000) return false;
      if (periodFilter === 'month' && ms < now - 30 * 24 * 60 * 60 * 1000) return false;
      return true;
    });
  }, [gatePasses, periodFilter, semFilter, divFilter]);

  const stats = useMemo(() => {
    const total = filteredPasses.length;
    const approvedOrDone = filteredPasses.filter((p) =>
      ['approved_qr_ready', 'exited', 'completed'].includes(p.status)
    ).length;
    const rejected = filteredPasses.filter((p) => p.status === 'rejected').length;
    const currentlyOutside = filteredPasses.filter((p) => p.status === 'exited').length;
    const lateReturns = movements.filter((m) => m.isLateReturn).length;
    return { total, approvedOrDone, rejected, currentlyOutside, lateReturns };
  }, [filteredPasses, movements]);

  const semesterBreakdown = useMemo(() => {
    const semesters: SemesterNumber[] = [1, 2, 3, 4, 5, 6];
    return semesters.map((sem) => {
      const items = filteredPasses.filter((p) => p.semesterNumber === sem);
      return {
        sem,
        total: items.length,
        divA: items.filter((p) => p.divisionName === 'A').length,
        divB: items.filter((p) => p.divisionName === 'B').length,
        approved: items.filter((p) =>
          ['approved_qr_ready', 'exited', 'completed'].includes(p.status)
        ).length,
        rejected: items.filter((p) => p.status === 'rejected').length,
      };
    });
  }, [filteredPasses]);

  const exportPassesCsv = () => {
    if (!canExport) return;
    const rows = filteredPasses.map((p) => ({
      PassNumber: p.passNumber,
      RollNumber: p.rollNumber,
      StudentName: p.studentName,
      Branch: p.branchCode,
      Semester: p.semesterNumber,
      Division: p.divisionName,
      Category: p.reasonCategory,
      Status: p.status,
      RejectedBy: p.rejectedByRole || '',
      RejectionReason: p.rejectionReason || '',
      CreatedAt: p.createdAt?.toDate ? p.createdAt.toDate().toISOString() : '',
    }));
    const csv = Papa.unparse(rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `campusgate_passes_${periodFilter}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const exportMovementsCsv = () => {
    if (!canExport) return;
    const rows = movements.map((m) => ({
      MovementType: m.movementType,
      ScanResult: m.scanResult,
      RollNumber: m.rollNumber || '',
      StudentName: m.studentName || '',
      Semester: m.semesterNumber || '',
      Division: m.divisionName || '',
      GuardName: m.guardName,
      IsLateReturn: m.isLateReturn ? 'YES' : 'NO',
      Remarks: m.remarks || '',
      Timestamp: m.createdAt?.toDate ? m.createdAt.toDate().toISOString() : '',
    }));
    const csv = Papa.unparse(rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'campusgate_movements.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  const lateMovements = movements.filter((m) => m.isLateReturn);
  const outsidePasses = gatePasses.filter((p) => p.status === 'exited');

  return (
    <div className="space-y-6">
      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(['today', 'week', 'month', 'all'] as const).map((period) => (
              <button
                key={period}
                type="button"
                onClick={() => setPeriodFilter(period)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  periodFilter === period
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {period === 'today'
                  ? 'Daily'
                  : period === 'week'
                  ? 'Weekly'
                  : period === 'month'
                  ? 'Monthly'
                  : 'All Time'}
              </button>
            ))}
          </div>

          <select
            value={semFilter}
            onChange={(e) => setSemFilter(e.target.value)}
            aria-label="Filter by semester"
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-800 dark:text-slate-200 min-h-[36px]"
          >
            <option value="all">All Semesters (1–6)</option>
            {[1, 2, 3, 4, 5, 6].map((s) => (
              <option key={s} value={s}>
                Semester {s}
              </option>
            ))}
          </select>

          <select
            value={divFilter}
            onChange={(e) => setDivFilter(e.target.value)}
            aria-label="Filter by division"
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-800 dark:text-slate-200 min-h-[36px]"
          >
            <option value="all">Divisions A &amp; B</option>
            <option value="A">Division A</option>
            <option value="B">Division B</option>
          </select>
        </div>

        {canExport && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={exportPassesCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export Passes CSV
            </button>
            <button
              type="button"
              onClick={exportMovementsCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export Movements CSV
            </button>
          </div>
        )}
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {[
          { label: 'Total Requests', value: stats.total },
          { label: 'Approved / Active', value: stats.approvedOrDone },
          { label: 'Rejected', value: stats.rejected },
          { label: 'Currently Outside', value: stats.currentlyOutside },
          { label: 'Late Returns', value: stats.lateReturns },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4"
          >
            <p className="text-xs text-slate-500 dark:text-slate-400">{item.label}</p>
            <p className="text-2xl font-bold text-slate-900 dark:text-white tabular-nums mt-1">
              {item.value}
            </p>
          </div>
        ))}
      </div>

      {/* Semester & Division Breakdown Table */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            Semester-Wise &amp; Division-Wise Summary (Computer Technology)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                <th className="py-3 px-4 font-medium">Semester</th>
                <th className="py-3 px-4 font-medium text-right">Total</th>
                <th className="py-3 px-4 font-medium text-right">Division A</th>
                <th className="py-3 px-4 font-medium text-right">Division B</th>
                <th className="py-3 px-4 font-medium text-right">Approved</th>
                <th className="py-3 px-4 font-medium text-right">Rejected</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {semesterBreakdown.map((row) => (
                <tr key={row.sem} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                  <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-white">
                    Semester {row.sem}
                  </td>
                  <td className="py-2.5 px-4 text-right tabular-nums">{row.total}</td>
                  <td className="py-2.5 px-4 text-right tabular-nums">{row.divA}</td>
                  <td className="py-2.5 px-4 text-right tabular-nums">{row.divB}</td>
                  <td className="py-2.5 px-4 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                    {row.approved}
                  </td>
                  <td className="py-2.5 px-4 text-right tabular-nums text-red-700 dark:text-red-400">
                    {row.rejected}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Currently Outside & Late Return Lists */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            Students Currently Outside ({outsidePasses.length})
          </h3>
          {outsidePasses.length === 0 ? (
            <p className="text-sm text-slate-500">No students currently outside campus.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {outsidePasses.map((p) => (
                <div key={p.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-white">
                      {p.studentName} · <span className="font-mono">{p.rollNumber}</span>
                    </p>
                    <p className="text-xs text-slate-500">
                      Sem {p.semesterNumber} Div {p.divisionName} · Due {formatTimestamp(p.expectedReturnAt)}
                    </p>
                  </div>
                  <StatusLabel status={p.status} />
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            Late Return Report ({lateMovements.length})
          </h3>
          {lateMovements.length === 0 ? (
            <p className="text-sm text-slate-500">No late returns recorded.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {lateMovements.map((m) => (
                <div key={m.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-white">
                      {m.studentName} · <span className="font-mono">{m.rollNumber}</span>
                    </p>
                    <p className="text-xs text-slate-500">
                      Returned: {formatTimestamp(m.actualTime)} · Expected: {formatTimestamp(m.expectedReturnAt)}
                    </p>
                  </div>
                  <span className="text-xs font-medium text-red-600 dark:text-red-400">
                    Late Return
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Complete Gate Movement Log */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            Gate Movement History ({movements.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs text-slate-500">
                <th className="py-3 px-4 font-medium">Student</th>
                <th className="py-3 px-4 font-medium">Movement</th>
                <th className="py-3 px-4 font-medium">Result</th>
                <th className="py-3 px-4 font-medium">Guard</th>
                <th className="py-3 px-4 font-medium text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {movements.slice(0, 25).map((m) => (
                <tr key={m.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                  <td className="py-2.5 px-4 text-slate-900 dark:text-white">
                    {m.studentName ? `${m.studentName} (${m.rollNumber})` : 'Unknown Token'}
                  </td>
                  <td className="py-2.5 px-4 text-xs uppercase font-mono">{m.movementType}</td>
                  <td className="py-2.5 px-4 text-xs font-mono">{m.scanResult}</td>
                  <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">{m.guardName}</td>
                  <td className="py-2.5 px-4 text-right text-xs font-mono tabular-nums text-slate-500">
                    {formatTimestamp(m.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
