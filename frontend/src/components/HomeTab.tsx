import React, { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Bot, CalendarClock, FileSpreadsheet, PenSquare, PlusCircle, Trash2 } from 'lucide-react';
import { formatDateShort, formatInr } from '../lib/format';
import type { HouseholdSummary, MainTab, Transaction, UnifiedAnalysisResponse } from '../types/finance';
import { ConfirmDialog } from './ConfirmDialog';
import { StabilityCard } from './StabilityCard';

interface HomeTabProps {
  summary: HouseholdSummary | null;
  unifiedAnalysis: UnifiedAnalysisResponse | null;
  recentTransactions: Transaction[];
  onDeleteTransaction: (txId: string) => Promise<void>;
  onNavigate: (tab: MainTab) => void;
  onOpenChat: () => void;
  onOpenInputHub: (mode: 'choose' | 'upload') => void;
}

// Strict palette-aligned chart shades (Bank Navy, Growth Green, and neutral Steel Mist tones)
const CATEGORY_COLORS = ['#0F7A55', '#0B1F3A', '#3B6E8C', '#5C7B6F', '#7C8FA6', '#9BB0C9'];

export const HomeTab: React.FC<HomeTabProps> = ({
  summary,
  unifiedAnalysis,
  recentTransactions,
  onDeleteTransaction,
  onNavigate,
  onOpenChat,
  onOpenInputHub,
}) => {
  const [txToDelete, setTxToDelete] = useState<Transaction | null>(null);
  const [deleting, setDeleting] = useState(false);

  const confirmDelete = async () => {
    if (!txToDelete) return;
    setDeleting(true);
    try {
      await onDeleteTransaction(txToDelete.id);
      setTxToDelete(null);
    } finally {
      setDeleting(false);
    }
  };

  const activeSummary = unifiedAnalysis?.summary_compatible || summary;

  if (!activeSummary) {
    return (
      <div className="card-surface p-8 text-center">
        <h2 className="text-lg font-semibold text-[#0B1F3A]">Loading household summary...</h2>
      </div>
    );
  }

  const { cashflow, category_spending, monthly_series, upcoming_commitments, goals_overview } = activeSummary;
  const displayHouseholdName = activeSummary.household_name.replace(/\s*\(Demo\)$/i, '');
  const isCsvActive = unifiedAnalysis?.session.data_source === 'csv_upload';
  const hasAnyTransactions = isCsvActive ? monthly_series.length > 0 : recentTransactions.length > 0;

  return (
    <div className="space-y-6">
      {/* Unified Data Input Hub Banner */}
      <div className="card-surface p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#0B1F3A]">How would you like to add your financial data?</h3>
          <span className="text-[11px] text-[#0B1F3A]/65">
            Both Manual Entry and CSV Uploads run through SpendWise AI&apos;s single unified analysis engine
          </span>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <button
            type="button"
            onClick={() => onNavigate('Money')}
            className="flex items-start gap-3 rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] p-3.5 text-left transition-colors hover:border-[#0F7A55]"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0B1F3A] text-white">
              <PenSquare className="h-4 w-4" />
            </div>
            <div>
              <p className="text-xs font-bold text-[#0B1F3A]">Option 1 — Manual Entry</p>
              <p className="text-[11px] text-[#0B1F3A]/75">
                Enter your income, expenses, savings, loans, bills, IOUs, and goals.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onOpenInputHub('upload')}
            className="flex items-start gap-3 rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] p-3.5 text-left transition-colors hover:border-[#0F7A55]"
          >
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#0F7A55] text-white">
              <FileSpreadsheet className="h-4 w-4" />
            </div>
            <div>
              <p className="text-xs font-bold text-[#0B1F3A]">Option 2 — Upload CSV</p>
              <p className="text-[11px] text-[#0B1F3A]/75">
                Upload an existing financial dataset, preview preprocessing results, and run AI analysis.
              </p>
            </div>
          </button>
        </div>
      </div>

      {/* Overall Household Summary & Ask SpendWise AI Entry Point */}
      <div className="card-surface flex flex-col justify-between gap-4 p-5 md:flex-row md:items-center">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-[#0B1F3A]">{displayHouseholdName}</h2>
          <p className="text-sm text-[#0B1F3A]/80">{activeSummary.overall_narrative}</p>
          <p className="text-xs text-[#0B1F3A]/60">
            Formula: {cashflow.formula}
            {activeSummary.private_entries_excluded_count > 0
              ? ` (${activeSummary.private_entries_excluded_count} private/unshared entry/entries excluded from shared totals)`
              : ''}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => (isCsvActive ? onOpenInputHub('upload') : onNavigate('Money'))}
            className="btn-secondary inline-flex items-center gap-2 px-4 py-2.5 text-sm"
          >
            <PlusCircle className="h-4 w-4 text-[#0F7A55]" />
            {isCsvActive ? 'Upload Another CSV' : 'Add Entry'}
          </button>
          <button
            type="button"
            onClick={onOpenChat}
            className="btn-primary inline-flex items-center gap-2 px-4 py-2.5 text-sm"
          >
            <Bot className="h-4 w-4" />
            Ask SpendWise AI
          </button>
        </div>
      </div>

      {/* 4 Core KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#0B1F3A]/60">Monthly Income (Shared)</p>
          <p className="mt-2 text-2xl font-bold text-[#0F7A55]">{formatInr(cashflow.confirmed_income)}</p>
          <p className="mt-1 text-xs text-[#0B1F3A]/60">User-entered shared income</p>
        </div>
        <div className="card-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#0B1F3A]/60">Recorded Expenses</p>
          <p className="mt-2 text-2xl font-bold text-[#0B1F3A]">{formatInr(cashflow.recorded_expenses)}</p>
          <p className="mt-1 text-xs text-[#0B1F3A]/60">User-entered shared expenses</p>
        </div>
        <div className="card-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#0B1F3A]/60">Commitments (EMIs + Bills)</p>
          <p className="mt-2 text-2xl font-bold text-[#0B1F3A]">{formatInr(cashflow.total_commitments)}</p>
          <p className="mt-1 text-xs text-[#0B1F3A]/60">
            EMIs {formatInr(cashflow.monthly_loan_emis)} + Bills {formatInr(cashflow.upcoming_bill_commitments)}
          </p>
        </div>
        <div className="card-surface p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#0B1F3A]/60">Available Balance</p>
          <p
            className={`mt-2 text-2xl font-bold ${
              cashflow.available_balance < 0 ? 'text-[#B91C1C]' : 'text-[#0F7A55]'
            }`}
          >
            {formatInr(cashflow.available_balance)}
          </p>
          <p className="mt-1 text-xs text-[#0B1F3A]/60">Calculated after expenses & commitments</p>
        </div>
      </div>

      {/* Charts Row: Income vs Expenses & Spending by Category */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="card-surface p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-semibold text-[#0B1F3A]">Income vs. Expenses & Repayments</h3>
            <span className="text-xs text-[#0B1F3A]/60">Calculated</span>
          </div>
          {!hasAnyTransactions ? (
            <div className="flex h-60 flex-col items-center justify-center rounded-lg border border-dashed border-[#DCE3EE] bg-[#F7F9FC] p-4 text-center">
              <p className="text-sm font-medium text-[#0B1F3A]">No transactions recorded yet</p>
              <p className="mt-1 text-xs text-[#0B1F3A]/70">Add your first income or expense in Money to plot cash flow.</p>
              <button type="button" onClick={() => onNavigate('Money')} className="btn-primary mt-3 px-3 py-1.5 text-xs">
                Go to Money
              </button>
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthly_series}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#DCE3EE" />
                  <XAxis dataKey="month" stroke="#0B1F3A" fontSize={12} />
                  <YAxis stroke="#0B1F3A" fontSize={12} />
                  <Tooltip formatter={(val: number) => formatInr(val)} />
                  <Bar dataKey="income" name="Income" fill="#0F7A55" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="expenses" name="Expenses" fill="#0B1F3A" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="repayments" name="Loan EMIs" fill="#7C8FA6" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="card-surface p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-semibold text-[#0B1F3A]">Spending by Category</h3>
            <span className="text-xs text-[#0B1F3A]/60">Shared expenses</span>
          </div>
          {category_spending.length === 0 ? (
            <div className="flex h-60 flex-col items-center justify-center rounded-lg border border-dashed border-[#DCE3EE] bg-[#F7F9FC] p-4 text-center">
              <p className="text-sm font-medium text-[#0B1F3A]">No category expenses yet</p>
              <p className="mt-1 text-xs text-[#0B1F3A]/70">Expense categories appear here automatically.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-2">
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={category_spending}
                      dataKey="amount"
                      nameKey="category"
                      innerRadius={45}
                      outerRadius={80}
                      paddingAngle={2}
                    >
                      {category_spending.map((entry, idx) => (
                        <Cell key={entry.category} fill={CATEGORY_COLORS[idx % CATEGORY_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(val: number) => formatInr(val)} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="space-y-2 text-xs">
                {category_spending.slice(0, 6).map((c, idx) => (
                  <li key={c.category} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 truncate">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: CATEGORY_COLORS[idx % CATEGORY_COLORS.length] }}
                      />
                      <span className="truncate font-medium text-[#0B1F3A]">{c.category}</span>
                    </span>
                    <span className="font-semibold text-[#0B1F3A]">{formatInr(c.amount)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      {/* Savings Goal Progress & Upcoming Bills / EMI Reminders */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="card-surface p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-semibold text-[#0B1F3A]">Savings & Goal Progress</h3>
            <button type="button" onClick={() => onNavigate('Goals')} className="text-xs font-semibold text-[#0F7A55] underline">
              Manage Goals
            </button>
          </div>
          {goals_overview.items.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#DCE3EE] bg-[#F7F9FC] p-4 text-center text-xs text-[#0B1F3A]/70">
              No savings goals yet. Create an Emergency Fund or Education goal in the Goals tab.
            </div>
          ) : (
            <div className="space-y-4">
              {goals_overview.items.map((g) => (
                <div key={g.id} className="space-y-1.5">
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium text-[#0B1F3A]">{g.title}</span>
                    <span className="text-xs font-semibold text-[#0F7A55]">{g.progress_percent}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[#DCE3EE]">
                    <div
                      className="h-full rounded-full bg-[#0F7A55]"
                      style={{ width: `${Math.min(100, g.progress_percent)}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-xs text-[#0B1F3A]/70">
                    <span>
                      {formatInr(g.current_amount)} of {formatInr(g.target_amount)}
                    </span>
                    <span>Est. monthly needed: {formatInr(g.estimated_monthly_saving_needed)}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card-surface p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-base font-semibold text-[#0B1F3A]">Upcoming Bills & EMI Reminders</h3>
            <button type="button" onClick={() => onNavigate('Money')} className="text-xs font-semibold text-[#0F7A55] underline">
              View All
            </button>
          </div>
          {upcoming_commitments.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#DCE3EE] bg-[#F7F9FC] p-4 text-center text-xs text-[#0B1F3A]/70">
              No upcoming bills or active loan EMIs recorded.
            </div>
          ) : (
            <ul className="divide-y divide-[#DCE3EE]">
              {upcoming_commitments.slice(0, 5).map((item) => (
                <li key={item.id} className="flex items-center justify-between py-2.5 text-sm">
                  <div className="flex items-center gap-2.5">
                    <CalendarClock className="h-4 w-4 shrink-0 text-[#0B1F3A]/60" />
                    <div>
                      <p className="font-medium text-[#0B1F3A]">{item.title}</p>
                      <p className="text-xs text-[#0B1F3A]/60">
                        {item.kind === 'emi' ? 'Loan EMI' : 'Bill'} · Due {formatDateShort(item.due_date)}
                        {item.is_autopay ? ' · Auto-pay' : ' · Manual'}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold text-[#0B1F3A]">{formatInr(item.amount)}</p>
                    {item.status === 'overdue' && (
                      <span className="text-xs font-semibold text-[#B91C1C]">Overdue</span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Financial Stability Assessment (Unified Engine) */}
      {unifiedAnalysis && <StabilityCard assessment={unifiedAnalysis.stability_assessment} />}

      {/* Recent Transactions (Manual Ledger) or Approved CSV Monthly Table */}
      {isCsvActive && unifiedAnalysis ? (
        <div className="card-surface p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-[#0B1F3A]">Approved CSV Monthly Breakdown</h3>
              <p className="text-xs text-[#0B1F3A]/60">
                Chronological summary from cleansed shared records ({unifiedAnalysis.session.session_name})
              </p>
            </div>
            <button type="button" onClick={() => onNavigate('Insights')} className="btn-secondary px-3 py-1.5 text-xs">
              Forecast & Insights
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#DCE3EE] text-[#0B1F3A]/65">
                  <th className="py-2 pr-3">Month</th>
                  <th className="py-2 pr-3 text-right">Income</th>
                  <th className="py-2 pr-3 text-right">Expenses</th>
                  <th className="py-2 pr-3 text-right">Repayments (EMI)</th>
                  <th className="py-2 pr-3 text-right">Surplus</th>
                  <th className="py-2 text-right">Savings Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DCE3EE]">
                {unifiedAnalysis.monthly_trends.map((m, idx) => (
                  <tr key={String(m.month || idx)}>
                    <td className="py-2 pr-3 font-semibold text-[#0B1F3A]">{String(m.month)}</td>
                    <td className="py-2 pr-3 text-right text-[#0F7A55]">{formatInr(Number(m.income || 0))}</td>
                    <td className="py-2 pr-3 text-right">{formatInr(Number(m.expenses || 0))}</td>
                    <td className="py-2 pr-3 text-right">{formatInr(Number(m.repayments || 0))}</td>
                    <td className={`py-2 pr-3 text-right font-semibold ${Number(m.surplus || 0) < 0 ? 'text-[#B91C1C]' : 'text-[#0F7A55]'}`}>
                      {m.surplus !== null && m.surplus !== undefined ? formatInr(Number(m.surplus)) : 'Missing'}
                    </td>
                    <td className="py-2 text-right">
                      {m.savings_balance !== null && m.savings_balance !== undefined ? formatInr(Number(m.savings_balance)) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="card-surface p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-[#0B1F3A]">Recent Transactions</h3>
              <p className="text-xs text-[#0B1F3A]/60">Deleting a transaction refreshes all totals and charts immediately.</p>
            </div>
            <button type="button" onClick={() => onNavigate('Money')} className="btn-secondary px-3 py-1.5 text-xs">
              Full Ledger
            </button>
          </div>

          {recentTransactions.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[#DCE3EE] bg-[#F7F9FC] p-6 text-center">
              <p className="text-sm font-medium text-[#0B1F3A]">No transactions yet</p>
              <p className="mt-1 text-xs text-[#0B1F3A]/70">Start by recording a salary, grocery expense, or utility payment.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#DCE3EE] text-xs uppercase text-[#0B1F3A]/60">
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Description</th>
                    <th className="py-2 pr-3">Category</th>
                    <th className="py-2 pr-3">Member</th>
                    <th className="py-2 pr-3 text-right">Amount</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE3EE]">
                  {recentTransactions.slice(0, 8).map((tx) => (
                    <tr key={tx.id}>
                      <td className="py-2.5 pr-3 text-xs text-[#0B1F3A]/70">{formatDateShort(tx.transaction_date)}</td>
                      <td className="py-2.5 pr-3 font-medium text-[#0B1F3A]">
                        {tx.description || tx.category}
                        {tx.is_private && (
                          <span className="ml-2 rounded border border-[#DCE3EE] bg-[#F7F9FC] px-1.5 py-0.5 text-[10px] text-[#0B1F3A]/70">
                            Private
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-[#0B1F3A]/80">{tx.category}</td>
                      <td className="py-2.5 pr-3 text-xs text-[#0B1F3A]/80">{tx.member_name || 'Shared'}</td>
                      <td
                        className={`py-2.5 pr-3 text-right font-semibold ${
                          tx.type === 'income' ? 'text-[#0F7A55]' : 'text-[#0B1F3A]'
                        }`}
                      >
                        {tx.type === 'income' ? '+' : '-'}
                        {formatInr(tx.amount)}
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setTxToDelete(tx)}
                          className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-[#B91C1C] hover:bg-[#F7F9FC]"
                          aria-label={`Delete ${tx.description || tx.category}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(txToDelete)}
        title="Delete Transaction?"
        message={
          txToDelete
            ? `Are you sure you want to delete "${txToDelete.description || txToDelete.category}" (${formatInr(
                txToDelete.amount
              )})? This will update all household totals and charts.`
            : ''
        }
        loading={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setTxToDelete(null)}
      />
    </div>
  );
};
