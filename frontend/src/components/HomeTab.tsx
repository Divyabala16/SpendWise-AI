import React, { useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, ArrowRight, Plus, Target, Trash2, Upload } from 'lucide-react';
import { formatDateShort, formatInr, formatInrCompact } from '../lib/format';
import type { HouseholdSummary, MainTab, Transaction, UnifiedAnalysisResponse } from '../types/finance';
import { ConfirmDialog } from './ConfirmDialog';

interface HomeTabProps {
  summary: HouseholdSummary | null;
  unifiedAnalysis: UnifiedAnalysisResponse | null;
  recentTransactions: Transaction[];
  onDeleteTransaction: (txId: string) => Promise<void>;
  onNavigate: (tab: MainTab) => void;
  onOpenForecasting: () => void;
  onOpenInputHub: (mode: 'choose' | 'upload') => void;
}

const CHART_PALETTE = ['#16C79A', '#26A982', '#D9B66F', '#E47777', '#5EEAD4', '#66796F'];

export const HomeTab: React.FC<HomeTabProps> = ({
  summary,
  unifiedAnalysis,
  recentTransactions,
  onDeleteTransaction,
  onNavigate,
  onOpenForecasting,
  onOpenInputHub,
}) => {
  const [txToDelete, setTxToDelete] = useState<Transaction | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [chartMode, setChartMode] = useState<'trend' | 'compare'>('trend');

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
      <div className="card-surface p-8 text-center text-sm text-[#91A49A]">
        Loading household summary...
      </div>
    );
  }

  const { cashflow, category_spending, monthly_series, upcoming_commitments } = activeSummary;
  const displayHouseholdName = activeSummary.household_name.replace(/\s*\(Demo\)/gi, '');
  const isCsvActive = unifiedAnalysis?.session.data_source === 'csv_upload';
  const hasAnyTransactions = isCsvActive ? monthly_series.length > 0 : recentTransactions.length > 0;
  const isNegativeBalance = cashflow.available_balance < 0;
  const stabilityScore = unifiedAnalysis?.stability_assessment?.overall_score;
  const overdueCount = upcoming_commitments.filter((c) => c.status.toLowerCase() === 'overdue').length;
  const totalCategoryAmount = category_spending.reduce((sum, item) => sum + item.amount, 0);

  return (
    <div className="space-y-4">
      {/* 1. Greeting & Compact Action Pills (My-ui.docx Page 1) */}
      <section aria-label="Household summary header" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-xl font-bold tracking-tight text-[#E7F0EA] [overflow-wrap:anywhere] sm:text-2xl">
              {displayHouseholdName}
            </h2>
            <p className="text-xs text-[#91A49A]">
              {isCsvActive
                ? `${unifiedAnalysis?.session.session_name} · ${unifiedAnalysis?.session.analysis_period || 'Uploaded'}`
                : `Your household finances at a glance · ${activeSummary.period_label}`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('Money')}
              className="btn-secondary inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5 text-[#16C79A]" aria-hidden="true" />
              <span>Add Entry</span>
            </button>
            <button
              type="button"
              onClick={() => onOpenInputHub('upload')}
              className="btn-secondary inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs"
            >
              <Upload className="h-3.5 w-3.5 text-[#16C79A]" aria-hidden="true" />
              <span>Upload CSV</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('Goals')}
              className="btn-secondary inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs"
            >
              <Target className="h-3.5 w-3.5 text-[#16C79A]" aria-hidden="true" />
              <span>Set Goal</span>
            </button>
          </div>
        </div>

        {/* 2. Chronos Financial Vision Hero Strip */}
        <div
          aria-label="Financial vision banner"
          className={`hero-banner-emerald flex flex-col justify-between gap-2 px-4 py-3 sm:flex-row sm:items-center ${
            isNegativeBalance || overdueCount > 0 ? 'border-[#E47777]/45' : ''
          }`}
        >
          <div className="flex items-center gap-2.5 text-xs text-[#91A49A]">
            {(isNegativeBalance || overdueCount > 0) && (
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#E47777]" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <span className="font-semibold text-[#E7F0EA]">Chronos: Your Financial Vision</span>
              <span className="mx-2 text-[#66796F]">·</span>
              {isNegativeBalance ? (
                <span className="font-medium text-[#E47777]">
                  Deficit of {formatInr(Math.abs(cashflow.available_balance))}: spending and commitments exceed income.
                </span>
              ) : overdueCount > 0 ? (
                <span className="font-medium text-[#D9B66F]">
                  {overdueCount} overdue bill(s) need payment · Available balance {formatInr(cashflow.available_balance)}.
                </span>
              ) : (
                <span>
                  <strong className="text-[#16C79A]">{formatInr(cashflow.available_balance)}</strong> left after expenses and EMIs
                  {stabilityScore !== null && stabilityScore !== undefined ? ` · Stability ${stabilityScore}/100` : ''}.
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenForecasting}
            className="btn-secondary inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-[#16C79A]"
          >
            <span>Open Forecast</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </section>

      {/* 3. 4 Compact Dark Metric Cards */}
      <section aria-label="Monthly household money summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="card-surface p-4">
          <p className="text-[11px] font-medium text-[#91A49A]">Available Balance</p>
          <p
            className={`mt-1.5 text-xl font-bold tabular-nums sm:text-2xl ${
              isNegativeBalance ? 'text-[#E47777]' : 'text-[#16C79A]'
            }`}
          >
            {formatInr(cashflow.available_balance)}
          </p>
          <p className="mt-1 text-[11px] text-[#66796F]">
            <span
              className={`mr-1.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                isNegativeBalance ? 'bg-[#E47777]/15 text-[#E47777]' : 'bg-[#16C79A]/15 text-[#16C79A]'
              }`}
            >
              {isNegativeBalance ? 'Deficit' : '+ Net surplus'}
            </span>
            After commitments
          </p>
        </div>

        <div className="card-surface p-4">
          <p className="text-[11px] font-medium text-[#91A49A]">Income</p>
          <p className="mt-1.5 text-xl font-bold tabular-nums text-[#E7F0EA] sm:text-2xl">
            {formatInr(cashflow.confirmed_income)}
          </p>
          <p className="mt-1 text-[11px] text-[#66796F]">Confirmed shared income</p>
        </div>

        <div className="card-surface p-4">
          <p className="text-[11px] font-medium text-[#91A49A]">Expenses</p>
          <p className="mt-1.5 text-xl font-bold tabular-nums text-[#E47777] sm:text-2xl">
            {formatInr(cashflow.recorded_expenses)}
          </p>
          <p className="mt-1 text-[11px] text-[#66796F]">Recorded spending</p>
        </div>

        <div className="card-surface p-4">
          <p className="text-[11px] font-medium text-[#91A49A]">Commitments</p>
          <p className="mt-1.5 text-xl font-bold tabular-nums text-[#E7F0EA] sm:text-2xl">
            {formatInr(cashflow.total_commitments)}
          </p>
          <p className="mt-1 text-[11px] text-[#66796F] tabular-nums">
            EMIs {formatInr(cashflow.monthly_loan_emis)} · Bills {formatInr(cashflow.upcoming_bill_commitments)}
          </p>
        </div>
      </section>

      {/* 4. Full-Width Spending Trend / Compare Chart (My-ui.docx Page 1) */}
      <section className="card-surface p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-[#E7F0EA]">
              {chartMode === 'trend' ? 'Spending Trend' : 'Income vs. Expenses'}
            </h3>
            <p className="text-[11px] text-[#66796F]">
              {chartMode === 'trend'
                ? 'Recorded monthly expenses over time'
                : 'Monthly confirmed income, expenses, and EMIs'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <div
              role="group"
              aria-label="Dashboard chart view"
              className="inline-flex rounded-lg border border-[#24372E] bg-[#172720] p-0.5"
            >
              {(
                [
                  ['trend', 'Trend'],
                  ['compare', 'Compare'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setChartMode(mode)}
                  aria-pressed={chartMode === mode}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    chartMode === mode
                      ? 'bg-[#121E19] text-[#16C79A]'
                      : 'text-[#91A49A] hover:text-[#E7F0EA]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onOpenForecasting}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#16C79A] hover:underline"
            >
              <span>Open Forecast</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <p className="sr-only">
          Monthly income {formatInr(cashflow.confirmed_income)}, expenses {formatInr(cashflow.recorded_expenses)}, commitments{' '}
          {formatInr(cashflow.total_commitments)}, available balance {formatInr(cashflow.available_balance)}.
        </p>

        {!hasAnyTransactions ? (
          <div className="flex h-56 flex-col items-center justify-center rounded-lg border border-dashed border-[#24372E] bg-[#172720] p-5 text-center">
            <p className="text-xs font-medium text-[#91A49A]">No transactions recorded yet.</p>
            <div className="mt-3 flex gap-2">
              <button type="button" onClick={() => onNavigate('Money')} className="btn-primary px-3 py-1.5 text-xs">
                Add Entry
              </button>
              <button type="button" onClick={() => onOpenInputHub('upload')} className="btn-secondary px-3 py-1.5 text-xs">
                Upload CSV
              </button>
            </div>
          </div>
        ) : chartMode === 'trend' ? (
          <div className="h-56 w-full" aria-label="Monthly spending trend area chart">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={monthly_series} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="spendwiseEmeraldArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#16C79A" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#16C79A" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#24372E" vertical={false} />
                <XAxis dataKey="month" stroke="#66796F" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis
                  stroke="#66796F"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => formatInrCompact(Number(v))}
                />
                <Tooltip
                  formatter={(val: number) => formatInr(val)}
                  cursor={{ stroke: '#24372E', strokeWidth: 1 }}
                  contentStyle={{
                    backgroundColor: '#121E19',
                    borderColor: '#24372E',
                    borderRadius: '0.5rem',
                    color: '#E7F0EA',
                    fontSize: '12px',
                  }}
                  labelStyle={{ color: '#91A49A', fontWeight: 600 }}
                  itemStyle={{ color: '#E7F0EA' }}
                />
                <Area
                  type="monotone"
                  dataKey="expenses"
                  name="Expenses"
                  stroke="#16C79A"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#spendwiseEmeraldArea)"
                  dot={{ r: 3, fill: '#16C79A', stroke: '#080F0D', strokeWidth: 1.5 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        ) : (
          <div className="h-56 w-full" aria-label="Monthly income and expenses bar chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthly_series} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#24372E" vertical={false} />
                <XAxis dataKey="month" stroke="#66796F" fontSize={11} tickLine={false} axisLine={false} />
                <YAxis
                  stroke="#66796F"
                  fontSize={11}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => formatInrCompact(Number(v))}
                />
                <Tooltip
                  formatter={(val: number) => formatInr(val)}
                  cursor={{ fill: 'rgba(22, 199, 154, 0.08)' }}
                  contentStyle={{
                    backgroundColor: '#121E19',
                    borderColor: '#24372E',
                    borderRadius: '0.5rem',
                    color: '#E7F0EA',
                    fontSize: '12px',
                  }}
                  labelStyle={{ color: '#91A49A', fontWeight: 600 }}
                  itemStyle={{ color: '#E7F0EA' }}
                />
                <Legend wrapperStyle={{ fontSize: '11px', color: '#91A49A' }} />
                <Bar dataKey="income" name="Income" fill="#16C79A" radius={[3, 3, 0, 0]} />
                <Bar dataKey="expenses" name="Expenses" fill="#E47777" radius={[3, 3, 0, 0]} />
                <Bar dataKey="repayments" name="EMIs" fill="#D9B66F" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* 5. Structured Overview Table (Monthly Dataset Summary / Recent Activity) + Breakdown & Upcoming */}
      {isCsvActive && unifiedAnalysis && (
        <section className="card-surface p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[#E7F0EA]">Monthly Dataset Summary</h3>
              <p className="text-[11px] text-[#66796F]">
                Chronological household cash flow from {unifiedAnalysis.session.session_name}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('Insights')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#16C79A] hover:underline"
            >
              <span>View Insights</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b border-[#24372E] text-[11px] uppercase tracking-wide text-[#66796F]">
                  <th className="py-2 pr-3 font-medium">Month</th>
                  <th className="py-2 pr-3 text-right font-medium">Income</th>
                  <th className="py-2 pr-3 text-right font-medium">Expenses</th>
                  <th className="py-2 pr-3 text-right font-medium">EMIs</th>
                  <th className="py-2 pr-3 text-right font-medium">Surplus</th>
                  <th className="py-2 text-right font-medium">Savings Bal.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1D2E26]">
                {unifiedAnalysis.monthly_trends.slice(-6).map((m, idx) => {
                  const surplus = m.surplus !== null && m.surplus !== undefined ? Number(m.surplus) : null;
                  return (
                    <tr key={String(m.month || idx)} className="hover:bg-[#172720]/70">
                      <td className="py-2.5 pr-3 font-semibold text-[#E7F0EA]">{String(m.month)}</td>
                      <td className="py-2.5 pr-3 text-right text-[#16C79A]">{formatInr(Number(m.income || 0))}</td>
                      <td className="py-2.5 pr-3 text-right text-[#E47777]">{formatInr(Number(m.expenses || 0))}</td>
                      <td className="py-2.5 pr-3 text-right text-[#91A49A]">{formatInr(Number(m.repayments || 0))}</td>
                      <td
                        className={`py-2.5 pr-3 text-right font-semibold ${
                          surplus !== null && surplus < 0 ? 'text-[#E47777]' : 'text-[#16C79A]'
                        }`}
                      >
                        {surplus !== null ? formatInr(surplus) : '—'}
                      </td>
                      <td className="py-2.5 text-right text-[#E7F0EA]">
                        {m.savings_balance !== null && m.savings_balance !== undefined
                          ? formatInr(Number(m.savings_balance))
                          : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 6. Upcoming Commitments & Category Breakdown / Recent Activity */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="card-surface p-5 lg:col-span-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#E7F0EA]">Spending Breakdown</h3>
            <button
              type="button"
              onClick={() => onNavigate('Money')}
              className="text-xs font-semibold text-[#16C79A] hover:underline"
            >
              Details
            </button>
          </div>

          {category_spending.length === 0 ? (
            <div className="flex h-44 items-center justify-center text-xs text-[#66796F]">
              No category expenses recorded yet.
            </div>
          ) : (
            <ul className="space-y-3">
              {category_spending.slice(0, 5).map((c, idx) => {
                const pct = totalCategoryAmount > 0 ? Math.round((c.amount / totalCategoryAmount) * 100) : 0;
                return (
                  <li key={c.category} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-[#E7F0EA]">{c.category}</span>
                      <span className="shrink-0 tabular-nums text-[#91A49A]">
                        <strong className="text-[#E7F0EA]">{formatInr(c.amount)}</strong> ({pct}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#172720]">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, Math.max(4, pct))}%`,
                          backgroundColor: CHART_PALETTE[idx % CHART_PALETTE.length],
                        }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="card-surface p-5 lg:col-span-7">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#E7F0EA]">
              {isCsvActive ? 'Upcoming Payments' : 'Recent Activity & Upcoming'}
            </h3>
            <button
              type="button"
              onClick={() => onNavigate('Money')}
              className="text-xs font-semibold text-[#16C79A] hover:underline"
            >
              View all
            </button>
          </div>

          {!isCsvActive && recentTransactions.length > 0 ? (
            <ul className="divide-y divide-[#1D2E26]">
              {recentTransactions.slice(0, 4).map((tx) => (
                <li key={tx.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[#E7F0EA]">
                      {tx.description || tx.category}
                      {tx.is_private && <span className="ml-1.5 text-[#66796F]">(Private)</span>}
                    </p>
                    <p className="text-[#66796F]">
                      {formatDateShort(tx.transaction_date)} · {tx.category}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5 tabular-nums">
                    <span className={`font-semibold ${tx.type === 'income' ? 'text-[#16C79A]' : 'text-[#E47777]'}`}>
                      {tx.type === 'income' ? '+' : '-'}
                      {formatInr(tx.amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setTxToDelete(tx)}
                      className="flex h-7 w-7 items-center justify-center rounded-lg text-[#E47777] hover:bg-[#E47777]/15"
                      aria-label={`Delete ${tx.description || tx.category}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          ) : upcoming_commitments.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#66796F]">No upcoming bills or EMIs.</p>
          ) : (
            <ul className="divide-y divide-[#1D2E26]">
              {upcoming_commitments.slice(0, 4).map((item) => (
                <li key={item.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[#E7F0EA]">{item.title}</p>
                    <p className="text-[#66796F]">
                      {item.kind === 'emi' ? 'EMI' : 'Bill'} · Due {formatDateShort(item.due_date)}
                    </p>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <p className="font-semibold text-[#E7F0EA]">{formatInr(item.amount)}</p>
                    {item.status === 'overdue' && <span className="font-semibold text-[#E47777]">Overdue</span>}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <ConfirmDialog
        open={Boolean(txToDelete)}
        title="Delete Transaction?"
        message={
          txToDelete
            ? `Delete "${txToDelete.description || txToDelete.category}" (${formatInr(
                txToDelete.amount
              )})? Household totals will update.`
            : ''
        }
        loading={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setTxToDelete(null)}
      />
    </div>
  );
};
