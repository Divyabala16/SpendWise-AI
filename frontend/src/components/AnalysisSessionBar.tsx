import React, { useState } from 'react';
import { ChevronDown, ChevronUp, FileText, GitCompare, PlusCircle, Trash2 } from 'lucide-react';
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
    <section
      aria-label="Active dataset bar"
      className="w-full border-b border-[#24372E] bg-[#0B1411]"
    >
      <div className="flex min-h-[44px] w-full flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-1.5 sm:px-6 lg:px-7">
        {/* Left: Active Dataset Name, Source & Date Range */}
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
          <FileText className="h-3.5 w-3.5 shrink-0 text-[#66796F]" aria-hidden="true" />
          <span className="truncate font-semibold text-[#E7F0EA]">
            {activeSession?.session_name || 'Manual Household Ledger'}
          </span>
          <span className="rounded border border-[#24372E] bg-[#172720] px-2 py-0.5 text-[11px] font-medium text-[#91A49A]">
            {activeSession?.data_source === 'csv_upload' ? 'CSV Upload' : 'Manual Ledger'}
          </span>
          {activeSession?.analysis_period && (
            <span className="text-[11px] text-[#66796F]">{activeSession.analysis_period}</span>
          )}
        </div>

        {/* Right: Actions */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={onOpenInputHub}
            className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-[#16C79A] transition-colors hover:bg-[#172720]"
          >
            <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Add / Upload Data</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setManageOpen((v) => !v);
              setComparison(null);
            }}
            aria-expanded={manageOpen}
            className="btn-secondary inline-flex min-h-[32px] items-center gap-1.5 rounded-lg px-3 py-1 text-xs"
          >
            <span>Datasets ({sessions.length})</span>
            {manageOpen ? (
              <ChevronUp className="h-3.5 w-3.5 text-[#66796F]" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-[#66796F]" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {activeSession?.overlapping_period_warning && (
        <div className="border-t border-[#24372E] bg-[#121E19] px-4 py-1.5 text-xs text-[#D9B66F] sm:px-6 lg:px-7">
          <div className="w-full">
            <strong>Notice:</strong> {activeSession.overlapping_period_warning}
          </div>
        </div>
      )}

      {manageOpen && (
        <div className="border-t border-[#24372E] bg-[#0B1411] px-4 py-4 sm:px-6 lg:px-7">
          <div className="w-full space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#91A49A]">
                Saved Datasets (Manual &amp; CSV stay separate)
              </h3>
              {approvedSessions.length >= 2 && (
                <button
                  type="button"
                  onClick={handleCompareAll}
                  className="btn-secondary inline-flex min-h-[34px] items-center gap-1.5 px-3 py-1 text-xs"
                >
                  <GitCompare className="h-3.5 w-3.5 text-[#16C79A]" aria-hidden="true" />
                  Compare
                </button>
              )}
            </div>

            {compareErr && <p className="text-xs font-medium text-[#E47777]">{compareErr}</p>}

            <HorizontalScrollStrip ariaLabel="Analysis sessions" itemGapClass="gap-3">
              {sessions.map((s) => {
                const canActivate = s.data_source === 'manual' || s.processing_status === 'approved_and_analyzed';
                return (
                  <div
                    key={s.session_id}
                    className={`w-72 shrink-0 snap-start rounded-xl border bg-[#121E19] p-3.5 ${
                      s.is_active ? 'border-[#16C79A]/70 ring-1 ring-[#16C79A]/20' : 'border-[#24372E]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-[#E7F0EA]">{s.session_name}</p>
                        <p className="mt-0.5 text-[11px] text-[#91A49A]">
                          {s.data_source === 'csv_upload' ? 'CSV Upload' : 'Manual Ledger'} · {s.analysis_period || 'No period'}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[#66796F]">
                          Status: {s.processing_status}
                          {s.row_count ? ` · ${s.row_count} rows` : ''}
                        </p>
                      </div>
                      {s.is_active && (
                        <span className="shrink-0 rounded-full bg-[#16C79A]/15 px-2 py-0.5 text-[10px] font-semibold text-[#16C79A]">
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
                          className="btn-secondary min-h-[32px] px-2.5 py-1 text-[11px]"
                        >
                          {canActivate ? 'Switch to Dataset' : 'Pending Approval'}
                        </button>
                      )}
                      {s.data_source === 'csv_upload' && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(s)}
                          className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#24372E] bg-[#172720] px-2.5 py-1 text-[11px] font-medium text-[#E47777] hover:border-[#E47777]/50"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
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
                <h4 className="text-xs font-bold text-[#E7F0EA]">Side-by-Side Session Comparison</h4>
                <p className="text-[11px] text-[#91A49A]">{comparison.note}</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs tabular-nums">
                    <thead>
                      <tr className="border-b border-[#24372E] text-[#66796F]">
                        <th className="py-2 pr-3 font-medium">Session</th>
                        <th className="py-2 pr-3 font-medium">Source</th>
                        <th className="py-2 pr-3 font-medium">Period</th>
                        <th className="py-2 pr-3 font-medium">Income</th>
                        <th className="py-2 pr-3 font-medium">Expenses</th>
                        <th className="py-2 pr-3 font-medium">Surplus</th>
                        <th className="py-2 pr-3 font-medium">Stability Score</th>
                      </tr>
                    </thead>
                    <tbody>
                      {comparison.compared_sessions.map((item) => (
                        <tr key={item.session_id} className="border-b border-[#1D2E26]">
                          <td className="py-2 pr-3 font-semibold text-[#E7F0EA]">{item.session_name}</td>
                          <td className="py-2 pr-3 text-[#91A49A]">{item.data_source}</td>
                          <td className="py-2 pr-3 text-[#91A49A]">{item.analysis_period || 'N/A'}</td>
                          <td className="py-2 pr-3 text-[#16C79A]">
                            {item.monthly_income !== null && item.monthly_income !== undefined
                              ? formatInr(item.monthly_income)
                              : 'Unavailable'}
                          </td>
                          <td className="py-2 pr-3 text-[#E47777]">
                            {item.monthly_expenses !== null && item.monthly_expenses !== undefined
                              ? formatInr(item.monthly_expenses)
                              : 'Unavailable'}
                          </td>
                          <td className="py-2 pr-3 text-[#E7F0EA]">
                            {item.monthly_surplus !== null && item.monthly_surplus !== undefined
                              ? formatInr(item.monthly_surplus)
                              : 'Unavailable'}
                          </td>
                          <td className="py-2 pr-3 font-semibold text-[#16C79A]">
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
    </section>
  );
};
