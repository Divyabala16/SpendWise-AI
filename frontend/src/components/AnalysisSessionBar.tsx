import React, { useState } from 'react';
import { Database, FileSpreadsheet, GitCompare, PlusCircle, Trash2 } from 'lucide-react';
import type { AnalysisSessionComparisonResponse, AnalysisSessionSummary } from '../types/finance';
import { formatInr } from '../lib/format';
import { ConfirmDialog } from './ConfirmDialog';

interface AnalysisSessionBarProps {
  sessions: AnalysisSessionSummary[];
  activeSession: AnalysisSessionSummary | null;
  onActivateSession: (sessionId: string) => Promise<void>;
  onDeleteSession: (sessionId: string) => Promise<void>;
  onCompareSessions: (sessionIds: string[]) => Promise<AnalysisSessionComparisonResponse>;
  onOpenInputHub: () => void;
}

export const AnalysisSessionBar: React.FC<AnalysisSessionBarProps> = ({
  sessions,
  activeSession,
  onActivateSession,
  onDeleteSession,
  onCompareSessions,
  onOpenInputHub,
}) => {
  const [manageOpen, setManageOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AnalysisSessionSummary | null>(null);
  const [comparison, setComparison] = useState<AnalysisSessionComparisonResponse | null>(null);
  const [compareErr, setCompareErr] = useState<string | null>(null);

  const approvedSessions = sessions.filter(
    (s) => s.data_source === 'manual' || s.processing_status === 'approved_and_analyzed'
  );

  const handleCompareAll = async () => {
    setCompareErr(null);
    const ids = approvedSessions.slice(0, 4).map((s) => s.session_id);
    if (ids.length < 2) {
      setCompareErr('At least two approved sessions (Manual + uploaded CSV) are needed to compare.');
      return;
    }
    try {
      const res = await onCompareSessions(ids);
      setComparison(res);
    } catch (err) {
      setCompareErr(err instanceof Error ? err.message : 'Unable to compare sessions.');
    }
  };

  return (
    <div className="border-b border-[#DCE3EE] bg-[#FFFFFF]">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded border border-[#DCE3EE] bg-[#F7F9FC] px-2.5 py-1 font-semibold text-[#0B1F3A]">
            {activeSession?.data_source === 'csv_upload' ? (
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#0F7A55]" />
            ) : (
              <Database className="h-3.5 w-3.5 text-[#0F7A55]" />
            )}
            Active Dataset: {activeSession?.session_name || 'Manual Household Ledger'}
          </span>

          <span className="rounded border border-[#DCE3EE] px-2 py-0.5 text-[11px] font-medium text-[#0B1F3A]">
            Source: {activeSession?.data_source === 'csv_upload' ? 'CSV Upload' : 'Manual Entry'}
          </span>

          {activeSession?.analysis_period && (
            <span className="rounded border border-[#DCE3EE] px-2 py-0.5 text-[11px] text-[#0B1F3A]/80">
              Period: {activeSession.analysis_period}
            </span>
          )}

          <span className="rounded border border-[#DCE3EE] px-2 py-0.5 text-[11px] text-[#0B1F3A]/80">
            Quality: {activeSession?.data_quality_status || 'clean'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenInputHub}
            className="btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
          >
            <PlusCircle className="h-3.5 w-3.5" />
            Add / Upload Financial Data
          </button>

          <button
            type="button"
            onClick={() => {
              setManageOpen((v) => !v);
              setComparison(null);
            }}
            className="btn-secondary px-3 py-1.5 text-xs"
          >
            Datasets & Sessions ({sessions.length})
          </button>
        </div>
      </div>

      {activeSession?.overlapping_period_warning && (
        <div className="border-t border-[#DCE3EE] bg-[#F7F9FC] px-4 py-1.5 text-xs text-[#0B1F3A] sm:px-6">
          <div className="mx-auto max-w-7xl">
            <strong>Notice:</strong> {activeSession.overlapping_period_warning}
          </div>
        </div>
      )}

      {manageOpen && (
        <div className="border-t border-[#DCE3EE] bg-[#F7F9FC] px-4 py-4 sm:px-6">
          <div className="mx-auto max-w-7xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#0B1F3A]">
                Analysis Sessions History (Manual & Uploaded CSVs stay strictly separate)
              </h3>
              {approvedSessions.length >= 2 && (
                <button
                  type="button"
                  onClick={handleCompareAll}
                  className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1 text-xs"
                >
                  <GitCompare className="h-3.5 w-3.5 text-[#0F7A55]" />
                  Compare Approved Sessions
                </button>
              )}
            </div>

            {compareErr && (
              <p className="text-xs text-[#B91C1C]">{compareErr}</p>
            )}

            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3">
              {sessions.map((s) => {
                const canActivate = s.data_source === 'manual' || s.processing_status === 'approved_and_analyzed';
                return (
                  <div
                    key={s.session_id}
                    className={`rounded-lg border p-3 ${
                      s.is_active ? 'border-[#0F7A55] bg-[#FFFFFF]' : 'border-[#DCE3EE] bg-[#FFFFFF]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-[#0B1F3A]">{s.session_name}</p>
                        <p className="text-[11px] text-[#0B1F3A]/70">
                          {s.data_source === 'csv_upload' ? 'CSV Upload' : 'Manual Ledger'} · {s.analysis_period || 'No period'}
                        </p>
                        <p className="text-[11px] text-[#0B1F3A]/65">
                          Status: {s.processing_status}
                          {s.row_count ? ` · ${s.row_count} rows` : ''}
                        </p>
                      </div>
                      {s.is_active && (
                        <span className="rounded bg-[#0F7A55] px-2 py-0.5 text-[10px] font-semibold text-white">
                          Active
                        </span>
                      )}
                    </div>

                    <div className="mt-2.5 flex items-center gap-2">
                      {!s.is_active && (
                        <button
                          type="button"
                          disabled={!canActivate || busyId === s.session_id}
                          onClick={async () => {
                            setBusyId(s.session_id);
                            try {
                              await onActivateSession(s.session_id);
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="btn-secondary px-2.5 py-1 text-[11px]"
                        >
                          {canActivate ? 'Switch to Dataset' : 'Pending Approval'}
                        </button>
                      )}
                      {s.data_source === 'csv_upload' && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(s)}
                          className="inline-flex items-center gap-1 rounded border border-[#DCE3EE] px-2 py-1 text-[11px] font-medium text-[#B91C1C] hover:bg-[#F7F9FC]"
                        >
                          <Trash2 className="h-3 w-3" />
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {comparison && (
              <div className="card-surface p-4 space-y-2">
                <h4 className="text-xs font-bold text-[#0B1F3A]">Side-by-Side Session Comparison</h4>
                <p className="text-[11px] text-[#0B1F3A]/70">{comparison.note}</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#DCE3EE] text-[#0B1F3A]/70">
                        <th className="py-1.5 pr-3">Session</th>
                        <th className="py-1.5 pr-3">Source</th>
                        <th className="py-1.5 pr-3">Period</th>
                        <th className="py-1.5 pr-3">Income</th>
                        <th className="py-1.5 pr-3">Expenses</th>
                        <th className="py-1.5 pr-3">Surplus</th>
                        <th className="py-1.5 pr-3">Stability Score</th>
                      </tr>
                    </thead>
                    <tbody>
                      {comparison.compared_sessions.map((item) => (
                        <tr key={item.session_id} className="border-b border-[#DCE3EE]/60">
                          <td className="py-1.5 pr-3 font-semibold">{item.session_name}</td>
                          <td className="py-1.5 pr-3">{item.data_source}</td>
                          <td className="py-1.5 pr-3">{item.analysis_period || 'N/A'}</td>
                          <td className="py-1.5 pr-3">
                            {item.monthly_income !== null && item.monthly_income !== undefined
                              ? formatInr(item.monthly_income)
                              : 'Unavailable'}
                          </td>
                          <td className="py-1.5 pr-3">
                            {item.monthly_expenses !== null && item.monthly_expenses !== undefined
                              ? formatInr(item.monthly_expenses)
                              : 'Unavailable'}
                          </td>
                          <td className="py-1.5 pr-3">
                            {item.monthly_surplus !== null && item.monthly_surplus !== undefined
                              ? formatInr(item.monthly_surplus)
                              : 'Unavailable'}
                          </td>
                          <td className="py-1.5 pr-3 font-semibold">
                            {item.stability_score !== null && item.stability_score !== undefined
                              ? `${item.stability_score}/100 (${item.stability_status})`
                              : item.stability_status}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Uploaded Analysis Session"
        message={`Delete "${deleteTarget?.session_name || ''}" and its private preprocessed files? Manual household entries will not be affected.`}
        confirmLabel="Delete Session"
        loading={busyId === deleteTarget?.session_id}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          setBusyId(deleteTarget.session_id);
          try {
            await onDeleteSession(deleteTarget.session_id);
            setDeleteTarget(null);
          } finally {
            setBusyId(null);
          }
        }}
      />
    </div>
  );
};
