import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Database, FileSpreadsheet, GitCompare, PlusCircle, Trash2 } from 'lucide-react';
import type { AnalysisSessionComparisonResponse, AnalysisSessionSummary } from '../types/finance';
import { formatInr } from '../lib/format';
import { ConfirmDialog } from './ConfirmDialog';
import { HorizontalScrollStrip } from './HorizontalScrollStrip';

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
    <div className="border-b border-[#E2E8F0] bg-[#FFFFFF]">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2.5 px-4 py-2 sm:px-6">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DDE5F4] bg-[#EEF2FF]/70 px-3 py-1 font-semibold text-[#0F172A]">
            {activeSession?.data_source === 'csv_upload' ? (
              <FileSpreadsheet className="h-3.5 w-3.5 text-[#4F46E5]" />
            ) : (
              <Database className="h-3.5 w-3.5 text-[#059669]" />
            )}
            <span>Active Dataset: {activeSession?.session_name || 'Manual Household Ledger'}</span>
          </span>

          <span className="rounded-full bg-[#F8FAFC] px-2.5 py-0.5 text-[11px] font-medium text-[#475569] ring-1 ring-[#E2E8F0]">
            {activeSession?.data_source === 'csv_upload' ? 'CSV Upload' : 'Manual Entry'}
          </span>

          {activeSession?.analysis_period && (
            <span className="rounded-full bg-[#F8FAFC] px-2.5 py-0.5 text-[11px] text-[#475569] ring-1 ring-[#E2E8F0]">
              {activeSession.analysis_period}
            </span>
          )}

          <span className="hidden rounded-full bg-[#F8FAFC] px-2.5 py-0.5 text-[11px] text-[#475569] ring-1 ring-[#E2E8F0] sm:inline-flex">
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
            className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
          >
            <span>Datasets &amp; Sessions ({sessions.length})</span>
            {manageOpen ? <ChevronUp className="h-3.5 w-3.5 text-[#64748B]" /> : <ChevronDown className="h-3.5 w-3.5 text-[#64748B]" />}
          </button>
        </div>
      </div>

      {activeSession?.overlapping_period_warning && (
        <div className="border-t border-[#E2E8F0] bg-[#F8FAFC] px-4 py-1.5 text-xs text-[#334155] sm:px-6">
          <div className="mx-auto max-w-7xl">
            <strong className="text-[#0F172A]">Period Notice:</strong> {activeSession.overlapping_period_warning}
          </div>
        </div>
      )}

      {manageOpen && (
        <div className="border-t border-[#E2E8F0] bg-[#F5F7FB] px-4 py-4 sm:px-6">
          <div className="mx-auto max-w-7xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-[#475569]">
                Analysis Sessions History (Manual &amp; Uploaded CSVs stay strictly separate)
              </h3>
              {approvedSessions.length >= 2 && (
                <button
                  type="button"
                  onClick={handleCompareAll}
                  className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                >
                  <GitCompare className="h-3.5 w-3.5 text-[#4F46E5]" />
                  Compare Approved Sessions
                </button>
              )}
            </div>

            {compareErr && <p className="text-xs font-medium text-[#DC2626]">{compareErr}</p>}

            <HorizontalScrollStrip ariaLabel="Analysis sessions" itemGapClass="gap-3">
              {sessions.map((s) => {
                const canActivate = s.data_source === 'manual' || s.processing_status === 'approved_and_analyzed';
                return (
                  <div
                    key={s.session_id}
                    className={`w-72 shrink-0 snap-start rounded-xl border bg-[#FFFFFF] p-3.5 transition ${
                      s.is_active ? 'border-[#4F46E5] ring-1 ring-[#4F46E5]/20' : 'border-[#E2E8F0]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-[#0F172A]">{s.session_name}</p>
                        <p className="mt-0.5 text-[11px] text-[#475569]">
                          {s.data_source === 'csv_upload' ? 'CSV Upload' : 'Manual Ledger'} · {s.analysis_period || 'No period'}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#64748B]">
                          Status: {s.processing_status}
                          {s.row_count ? ` · ${s.row_count} rows` : ''}
                        </p>
                      </div>
                      {s.is_active && (
                        <span className="shrink-0 rounded-full bg-[#4F46E5] px-2 py-0.5 text-[10px] font-semibold text-white">
                          Active
                        </span>
                      )}
                    </div>

                    <div className="mt-3 flex items-center gap-2">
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
                          className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] px-2 py-1 text-[11px] font-medium text-[#DC2626] hover:bg-[#FEF2F2]"
                        >
                          <Trash2 className="h-3 w-3" />
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </HorizontalScrollStrip>

            {comparison && (
              <div className="card-surface space-y-2 p-4">
                <h4 className="text-xs font-bold text-[#0F172A]">Side-by-Side Session Comparison</h4>
                <p className="text-[11px] text-[#475569]">{comparison.note}</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-[#E2E8F0] text-[#64748B]">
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
                        <tr key={item.session_id} className="border-b border-[#E2E8F0]/60">
                          <td className="py-1.5 pr-3 font-semibold text-[#0F172A]">{item.session_name}</td>
                          <td className="py-1.5 pr-3 text-[#475569]">{item.data_source}</td>
                          <td className="py-1.5 pr-3 text-[#475569]">{item.analysis_period || 'N/A'}</td>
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
                          <td className="py-1.5 pr-3 font-semibold text-[#0F172A]">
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
