import React, { useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, CalendarClock, PlusCircle, Trash2 } from 'lucide-react';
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

const CHART_COLORS = ['#0F7A55', '#0B1F3A', '#42546D', '#5C7B6F', '#7C8FA6', '#B8C5D9'];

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
  const [chartView, setChartView] = useState<'cashflow' | 'categories'>('cashflow');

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
        <h2 className="text-base font-semibold text-[#0B1F3A]">Loading household summary...</h2>
      </div>
    );
  }

  const { cashflow, category_spending, monthly_series, upcoming_commitments } = activeSummary;
  const displayHouseholdName = activeSummary.household_name.replace(/\s*\(Demo\)/gi, '');
  const isCsvActive = unifiedAnalysis?.session.data_source === 'csv_upload';
  const hasAnyTransactions = isCsvActive ? monthly_series.length > 0 : recentTransactions.length > 0;
  const isNegativeBalance = cashflow.available_balance < 0;

  return (
    <div className="space-y-6">
      {/* 1. Greeting & Short Household Overview */}
      <section aria-label="Household greeting" className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="min-w-0 space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#0F7A55] [overflow-wrap:anywhere]">
            {isCsvActive
              ? `Uploaded CSV · ${unifiedAnalysis?.session.session_name}`
              : `Household Summary · ${activeSummary.period_label}`}
          </p>
          <h2 className="text-2xl font-bold text-[#0B1F3A] [overflow-wrap:anywhere]">{displayHouseholdName}</h2>
          <p className="max-w-2xl text-base text-[#42546D]">{activeSummary.overall_narrative}</p>
        </div>

        <button
          type="button"
          onClick={() => (isCsvActive ? onOpenInputHub('upload') : onNavigate('Money'))}
          className="btn-primary inline-flex shrink-0 items-center justify-center gap-2 px-4 py-2.5 text-sm"
        >
          <PlusCircle className="h-4 w-4" aria-hidden="true" />
          <span>{isCsvActive ? 'Upload Another CSV' : 'Add Income or Expense'}</span>
        </button>
      </section>

      {/* 2. Primary Financial Hierarchy: Money Left This Month + Supporting Income/Expenses */}
      <section aria-label="Monthly household money summary" className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Primary Focal Metric */}
        <div className="card-surface flex flex-col justify-between p-6 lg:col-span-6">
          <div>
            <p className="text-sm font-semibold text-[#42546D]">Money left this month</p>
            <p
              className={`mt-2 text-3xl font-bold tabular-nums sm:text-4xl ${
                isNegativeBalance ? 'text-[#B91C1C]' : 'text-[#0F7A55]'
              }`}
            >
              {formatInr(cashflow.available_balance)}
            </p>
            <p className="mt-2 text-sm text-[#42546D]">After recorded expenses, EMIs and bills.</p>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE3EE] pt-3 text-xs text-[#42546D]">
            <span>
              Loans and scheduled bills:{' '}
              <strong className="tabular-nums text-[#0B1F3A]">{formatInr(cashflow.total_commitments)}</strong>
            </span>
            {activeSummary.private_entries_excluded_count > 0 && (
              <span>{activeSummary.private_entries_excluded_count} private entry/entries kept separate</span>
            )}
          </div>
        </div>

        {/* Supporting Secondary Figures */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:col-span-6">
          <div className="card-surface flex flex-col justify-between p-5">
            <div>
              <p className="text-sm font-semibold text-[#42546D]">Total household income</p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-[#0B1F3A]">
                {formatInr(cashflow.confirmed_income)}
              </p>
            </div>
            <p className="mt-3 text-xs text-[#42546D]">Confirmed shared money coming in</p>
          </div>

          <div className="card-surface flex flex-col justify-between p-5">
            <div>
              <p className="text-sm font-semibold text-[#42546D]">Total recorded expenses</p>
              <p className="mt-2 text-2xl font-bold tabular-nums text-[#0B1F3A]">
                {formatInr(cashflow.recorded_expenses)}
              </p>
            </div>
            <p className="mt-3 text-xs text-[#42546D]">Shared day-to-day spending before EMIs &amp; bills</p>
          </div>
        </div>
      </section>

      {/* 3. Single Meaningful Spending / Cash-Flow Visualization */}
      <section aria-label="Monthly spending overview" className="card-surface p-5 sm:p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-[#0B1F3A]">
              {chartView === 'cashflow'
                ? 'How are we managing our money this month?'
                : 'Where household money went'}
            </h3>
            <p className="text-sm text-[#42546D]">
              {chartView === 'cashflow'
                ? 'Monthly income compared with spending and loan repayments.'
                : 'Shared expenses grouped by everyday category.'}
            </p>
          </div>

          <div
            role="group"
            aria-label="Chart view toggle"
            className="inline-flex rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] p-1"
          >
            <button
              type="button"
              onClick={() => setChartView('cashflow')}
              aria-pressed={chartView === 'cashflow'}
              className={`min-h-[44px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                chartView === 'cashflow'
                  ? 'bg-[#0B1F3A] text-[#FFFFFF]'
                  : 'text-[#0B1F3A] hover:bg-[#FFFFFF]'
              }`}
            >
              Income vs. Spending
            </button>
            <button
              type="button"
              onClick={() => setChartView('categories')}
              aria-pressed={chartView === 'categories'}
              className={`min-h-[44px] rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                chartView === 'categories'
                  ? 'bg-[#0B1F3A] text-[#FFFFFF]'
                  : 'text-[#0B1F3A] hover:bg-[#FFFFFF]'
              }`}
            >
              By Category
            </button>
          </div>
        </div>

        <p className="sr-only">
          Monthly income is {formatInr(cashflow.confirmed_income)}, recorded expenses are{' '}
          {formatInr(cashflow.recorded_expenses)}, commitments are {formatInr(cashflow.total_commitments)}, and money
          left this month is {formatInr(cashflow.available_balance)}.
        </p>

        {!hasAnyTransactions ? (
          <div className="flex h-64 flex-col items-center justify-center rounded-lg border border-dashed border-[#DCE3EE] bg-[#F7F9FC] p-6 text-center">
            <p className="text-base font-semibold text-[#0B1F3A]">No transactions recorded yet</p>
            <p className="mt-1 max-w-sm text-sm text-[#42546D]">
              Record your household income and expenses in Money, or upload a CSV dataset to see your monthly summary.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2.5">
              <button type="button" onClick={() => onNavigate('Money')} className="btn-primary px-4 py-2 text-sm">
                Go to Money
              </button>
              <button
                type="button"
                onClick={() => onOpenInputHub('upload')}
                className="btn-secondary px-4 py-2 text-sm"
              >
                Upload CSV
              </button>
            </div>
          </div>
        ) : chartView === 'cashflow' ? (
          <div className="h-64 w-full" aria-label="Bar chart of monthly income, expenses, and loan repayments">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthly_series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#DCE3EE" vertical={false} />
                <XAxis dataKey="month" stroke="#42546D" fontSize={12} tickLine={false} />
                <YAxis
                  stroke="#42546D"
                  fontSize={12}
                  tickLine={false}
                  tickFormatter={(v) => formatInrCompact(Number(v))}
                />
                <Tooltip
                  formatter={(val: number) => formatInr(val)}
                  contentStyle={{ borderRadius: '0.5rem', borderColor: '#DCE3EE', fontSize: '13px' }}
                />
                <Legend wrapperStyle={{ fontSize: '13px' }} />
                <Bar dataKey="income" name="Income" fill="#0F7A55" radius={[4, 4, 0, 0]} />
                <Bar dataKey="expenses" name="Expenses" fill="#0B1F3A" radius={[4, 4, 0, 0]} />
                <Bar dataKey="repayments" name="Loan EMIs" fill="#7C8FA6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        ) : category_spending.length === 0 ? (
          <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-[#DCE3EE] bg-[#F7F9FC] text-sm text-[#42546D]">
            No category expenses recorded yet.
          </div>
        ) : (
          <div className="grid grid-cols-1 items-center gap-6 sm:grid-cols-2">
            <div className="h-60 w-full" aria-label="Donut chart of household spending by category">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={category_spending}
                    dataKey="amount"
                    nameKey="category"
                    innerRadius={52}
                    outerRadius={86}
                    paddingAngle={2}
                  >
                    {category_spending.map((entry, idx) => (
                      <Cell key={entry.category} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(val: number) => formatInr(val)} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <ul className="space-y-2.5 text-sm">
              {category_spending.slice(0, 6).map((c, idx) => (
                <li key={c.category} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 truncate">
                    <span
                      className="h-3 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                    />
                    <span className="truncate font-medium text-[#0B1F3A]">{c.category}</span>
                  </span>
                  <span className="font-semibold tabular-nums text-[#0B1F3A]">{formatInr(c.amount)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* 4. Upcoming Payments + Small Recent Activity Preview (with Delete confirmation preserved) */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Upcoming Payments */}
        <div className="card-surface flex flex-col justify-between p-5">
          <div>
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-[#0B1F3A]">Upcoming payments</h3>
                <p className="text-xs text-[#42546D]">Next scheduled bills and loan EMIs</p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('Money')}
                className="inline-flex min-h-[44px] items-center gap-1 px-2 text-sm font-semibold text-[#0F7A55] hover:underline"
              >
                <span>View all</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {upcoming_commitments.length === 0 ? (
              <div className="card-subtle p-6 text-center text-sm text-[#42546D]">
                No upcoming bills or active loan EMIs recorded.
              </div>
            ) : (
              <ul className="divide-y divide-[#DCE3EE]">
                {upcoming_commitments.slice(0, 3).map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <CalendarClock className="h-4 w-4 shrink-0 text-[#42546D]" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-[#0B1F3A]">{item.title}</p>
                        <p className="text-xs text-[#42546D]">
                          {item.kind === 'emi' ? 'Loan EMI' : 'Bill'} · Due {formatDateShort(item.due_date)}
                          {item.is_autopay ? ' · Auto-pay' : ' · Manual'}
                        </p>
                      </div>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className="font-bold text-[#0B1F3A]">{formatInr(item.amount)}</p>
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

        {/* Small Recent Activity Preview (Manual Transactions with Delete, or CSV Months Preview) */}
        <div className="card-surface flex flex-col justify-between p-5">
          <div>
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-[#0B1F3A]">
                  {isCsvActive ? 'Recent CSV months' : 'Recent activity'}
                </h3>
                <p className="text-xs text-[#42546D]">
                  {isCsvActive
                    ? 'Latest periods from your active uploaded file'
                    : 'Latest entries · Complete history lives in Money'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate(isCsvActive ? 'Insights' : 'Money')}
                className="inline-flex min-h-[44px] items-center gap-1 px-2 text-sm font-semibold text-[#0F7A55] hover:underline"
              >
                <span>{isCsvActive ? 'View all in Insights' : 'View all'}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {isCsvActive && unifiedAnalysis ? (
              <ul className="divide-y divide-[#DCE3EE]">
                {unifiedAnalysis.monthly_trends.slice(-3).map((m, idx) => {
                  const surplus = m.surplus !== null && m.surplus !== undefined ? Number(m.surplus) : null;
                  return (
                    <li
                      key={String(m.month || idx)}
                      className="flex items-center justify-between gap-3 py-3 text-sm tabular-nums"
                    >
                      <div>
                        <p className="font-semibold text-[#0B1F3A]">{String(m.month)}</p>
                        <p className="text-xs text-[#42546D]">
                          Income {formatInr(Number(m.income || 0))} · Expenses {formatInr(Number(m.expenses || 0))}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-[#42546D]">Money left</p>
                        <p
                          className={`font-bold ${
                            surplus !== null && surplus < 0 ? 'text-[#B91C1C]' : 'text-[#0F7A55]'
                          }`}
                        >
                          {surplus !== null ? formatInr(surplus) : 'Missing'}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : recentTransactions.length === 0 ? (
              <div className="card-subtle p-6 text-center text-sm text-[#42546D]">
                No recent entries yet. Add your first income or expense in Money.
              </div>
            ) : (
              <ul className="divide-y divide-[#DCE3EE]">
                {recentTransactions.slice(0, 4).map((tx) => (
                  <li key={tx.id} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[#0B1F3A]">
                        {tx.description || tx.category}
                        {tx.is_private && (
                          <span className="ml-2 rounded border border-[#DCE3EE] bg-[#F7F9FC] px-1.5 py-0.5 text-[11px] font-medium text-[#42546D]">
                            Private
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-[#42546D]">
                        {formatDateShort(tx.transaction_date)} · {tx.category}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 tabular-nums">
                      <span
                        className={`font-bold ${tx.type === 'income' ? 'text-[#0F7A55]' : 'text-[#0B1F3A]'}`}
                      >
                        {tx.type === 'income' ? '+' : '-'}
                        {formatInr(tx.amount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setTxToDelete(tx)}
                        className="flex h-11 w-11 items-center justify-center rounded-lg text-[#B91C1C] hover:bg-[#F7F9FC]"
                        aria-label={`Delete ${tx.description || tx.category}`}
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* Quiet Next-Step Links (keeps deep tools 1 click away without card clutter) */}
      <nav
        aria-label="Helpful next sections"
        className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-[#DCE3EE] pt-4 text-sm"
      >
        <button
          type="button"
          onClick={() => onNavigate('Goals')}
          className="inline-flex min-h-[44px] items-center gap-1.5 font-semibold text-[#0B1F3A] hover:text-[#0F7A55]"
        >
          <span>Manage savings goals</span>
          <ArrowRight className="h-4 w-4 text-[#0F7A55]" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => onNavigate('Save & Benefits')}
          className="inline-flex min-h-[44px] items-center gap-1.5 font-semibold text-[#0B1F3A] hover:text-[#0F7A55]"
        >
          <span>Check government schemes</span>
          <ArrowRight className="h-4 w-4 text-[#0F7A55]" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onOpenForecasting}
          className="inline-flex min-h-[44px] items-center gap-1.5 font-semibold text-[#0B1F3A] hover:text-[#0F7A55]"
        >
          <span>View 12-month forecast &amp; insights</span>
          <ArrowRight className="h-4 w-4 text-[#0F7A55]" aria-hidden="true" />
        </button>
      </nav>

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
