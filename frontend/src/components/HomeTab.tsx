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
import {
  ArrowRight,
  Bot,
  CalendarClock,
  ChevronRight,
  Compass,
  LineChart as LineChartIcon,
  PiggyBank,
  PlusCircle,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { formatDateShort, formatInr, formatInrCompact } from '../lib/format';
import type { HouseholdSummary, MainTab, Transaction, UnifiedAnalysisResponse } from '../types/finance';
import { ConfirmDialog } from './ConfirmDialog';
import { HorizontalScrollStrip } from './HorizontalScrollStrip';

interface HomeTabProps {
  summary: HouseholdSummary | null;
  unifiedAnalysis: UnifiedAnalysisResponse | null;
  recentTransactions: Transaction[];
  onDeleteTransaction: (txId: string) => Promise<void>;
  onNavigate: (tab: MainTab) => void;
  onOpenForecasting: () => void;
  onOpenChat: (initialPrompt?: string) => void;
  onOpenInputHub: (mode: 'choose' | 'upload') => void;
}

const CHART_COLORS = ['#4F46E5', '#059669', '#0F172A', '#0EA5E9', '#6366F1', '#64748B'];

const QUICK_AI_PROMPTS = [
  'What is my total monthly income and available balance?',
  'Analyze my spending and financial stability score.',
  'What are my 12-month expense and savings projections?',
];

export const HomeTab: React.FC<HomeTabProps> = ({
  summary,
  unifiedAnalysis,
  recentTransactions,
  onDeleteTransaction,
  onNavigate,
  onOpenForecasting,
  onOpenChat,
  onOpenInputHub,
}) => {
  const [txToDelete, setTxToDelete] = useState<Transaction | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [chartView, setChartView] = useState<'cashflow' | 'categories'>('cashflow');
  const [activityTab, setActivityTab] = useState<'activity' | 'commitments'>('activity');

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
        <h2 className="text-base font-semibold text-[#0F172A]">Loading household summary...</h2>
      </div>
    );
  }

  const { cashflow, category_spending, monthly_series, upcoming_commitments, goals_overview } = activeSummary;
  const displayHouseholdName = activeSummary.household_name.replace(/\s*\(Demo\)$/i, '');
  const isCsvActive = unifiedAnalysis?.session.data_source === 'csv_upload';
  const hasAnyTransactions = isCsvActive ? monthly_series.length > 0 : recentTransactions.length > 0;
  const stability = unifiedAnalysis?.stability_assessment;

  const featurePreviews = [
    {
      id: 'money',
      title: 'Money Management',
      description: 'Track household income, expenses, recurring bills, loan EMIs, and family IOUs.',
      icon: Wallet,
      accent: 'bg-[#EEF2FF] text-[#4F46E5]',
      onClick: () => onNavigate('Money'),
    },
    {
      id: 'goals',
      title: 'Financial Goals',
      description: 'Monitor goal progress, record contributions, and test save-first vs. EMI math.',
      icon: Target,
      accent: 'bg-[#ECFDF5] text-[#059669]',
      onClick: () => onNavigate('Goals'),
    },
    {
      id: 'save',
      title: 'Save & Benefits',
      description: 'Review spending prompts, savings containers, and official government schemes.',
      icon: PiggyBank,
      accent: 'bg-[#EEF2FF] text-[#4F46E5]',
      onClick: () => onNavigate('Save & Benefits'),
    },
    {
      id: 'investments',
      title: 'Investments',
      description: 'Compare Indian asset classes by risk and liquidity with SEBI educational guidance.',
      icon: Compass,
      accent: 'bg-[#ECFDF5] text-[#059669]',
      onClick: () => onNavigate('Investments'),
    },
    {
      id: 'insights',
      title: 'Financial Insights',
      description: 'Explore financial stability scores, resilience ratios, and exportable reports.',
      icon: LineChartIcon,
      accent: 'bg-[#EEF2FF] text-[#4F46E5]',
      onClick: () => onNavigate('Insights'),
    },
    {
      id: 'forecasting',
      title: 'Forecasting',
      description: 'Generate Chronos-Bolt multi-month projections with uncertainty ranges.',
      icon: TrendingUp,
      accent: 'bg-[#ECFDF5] text-[#059669]',
      onClick: onOpenForecasting,
    },
  ];

  const stabilityStatusLabel =
    stability?.status === 'strong'
      ? 'Strong'
      : stability?.status === 'moderate'
        ? 'Moderate'
        : stability?.status === 'needs_attention'
          ? 'Needs Attention'
          : 'Pending Data';

  const topInsightText =
    stability?.positive_indicators?.[0] ||
    stability?.risks?.[0] ||
    stability?.observations?.[0] ||
    'Add income, expenses, or upload a CSV to generate household stability insights.';

  return (
    <div className="space-y-6">
      {/* B. Welcome Section */}
      <section className="hero-header-wash flex flex-col justify-between gap-4 p-5 sm:p-6 lg:flex-row lg:items-center">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#DDE5F4] bg-[#FFFFFF] px-3 py-1 text-[11px] font-semibold text-[#3730A3]">
            <Sparkles className="h-3.5 w-3.5 text-[#4F46E5]" />
            <span>
              {isCsvActive
                ? `Uploaded Dataset · ${unifiedAnalysis?.session.session_name}`
                : `Household Overview · ${activeSummary.period_label}`}
            </span>
          </div>
          <h2 className="text-xl font-bold tracking-tight text-[#0F172A] sm:text-2xl">{displayHouseholdName}</h2>
          <p className="max-w-2xl text-sm text-[#475569]">{activeSummary.overall_narrative}</p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => (isCsvActive ? onOpenInputHub('upload') : onNavigate('Money'))}
            className="btn-secondary inline-flex items-center gap-2 px-4 py-2.5 text-sm"
          >
            <PlusCircle className="h-4 w-4 text-[#059669]" />
            {isCsvActive ? 'Upload Another CSV' : 'Add Entry'}
          </button>
          <button
            type="button"
            onClick={() => onOpenChat()}
            className="btn-indigo inline-flex items-center gap-2 px-4 py-2.5 text-sm shadow-sm"
          >
            <Bot className="h-4 w-4" />
            Ask SpendWise AI
          </button>
        </div>
      </section>

      {/* C. Important Financial Summary (Horizontal Card Rail + Desktop 4-up Grid) */}
      <section aria-label="Household key metrics">
        <HorizontalScrollStrip ariaLabel="Key financial metrics" itemGapClass="gap-4">
          <div className="card-surface min-w-[240px] flex-1 snap-start p-4 sm:min-w-[250px]">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">Monthly Income</p>
            <p className="mt-2 text-2xl font-bold tabular-nums text-[#059669]">
              {formatInr(cashflow.confirmed_income)}
            </p>
            <p className="mt-1 text-xs text-[#475569]">Shared household inflows this period</p>
          </div>

          <div className="card-surface min-w-[240px] flex-1 snap-start p-4 sm:min-w-[250px]">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">Monthly Expenses</p>
            <p className="mt-2 text-2xl font-bold tabular-nums text-[#0F172A]">
              {formatInr(cashflow.recorded_expenses)}
            </p>
            <p className="mt-1 text-xs text-[#475569]">Recorded shared household spending</p>
          </div>

          <div className="card-surface min-w-[240px] flex-1 snap-start p-4 sm:min-w-[250px]">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">Available Balance</p>
            <p
              className={`mt-2 text-2xl font-bold tabular-nums ${
                cashflow.available_balance < 0 ? 'text-[#DC2626]' : 'text-[#059669]'
              }`}
            >
              {formatInr(cashflow.available_balance)}
            </p>
            <p className="mt-1 text-xs text-[#475569]">
              After {formatInr(cashflow.total_commitments)} in EMIs &amp; bills
            </p>
          </div>

          <div className="card-surface min-w-[240px] flex-1 snap-start p-4 sm:min-w-[250px]">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">Goal Progress</p>
              <span className="text-xs font-bold tabular-nums text-[#4F46E5]">
                {goals_overview.overall_progress_percent}%
              </span>
            </div>
            <p className="mt-2 text-2xl font-bold tabular-nums text-[#0F172A]">
              {formatInr(goals_overview.total_saved)}
            </p>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
              <div
                className="h-full rounded-full bg-[#4F46E5]"
                style={{ width: `${Math.min(100, goals_overview.overall_progress_percent)}%` }}
              />
            </div>
            <p className="mt-1 text-xs text-[#475569]">of {formatInr(goals_overview.total_target)} total goal target</p>
          </div>
        </HorizontalScrollStrip>
      </section>

      {/* Main Hub Grid: Cash Flow Chart + Prominent Ask SpendWise AI Panel */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Financial Snapshot Chart (Left 7 cols) */}
        <div className="card-surface p-5 lg:col-span-7">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-[#0F172A]">
                {chartView === 'cashflow' ? 'Income vs. Expenses & Repayments' : 'Spending by Category'}
              </h3>
              <p className="text-xs text-[#475569]">
                {chartView === 'cashflow'
                  ? 'Chronological monthly cash-flow overview'
                  : 'Shared household expense distribution'}
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setChartView('cashflow')}
                className={`rounded-md px-2.5 py-1 font-semibold transition ${
                  chartView === 'cashflow' ? 'bg-[#FFFFFF] text-[#4F46E5] shadow-sm' : 'text-[#475569]'
                }`}
              >
                Cash Flow
              </button>
              <button
                type="button"
                onClick={() => setChartView('categories')}
                className={`rounded-md px-2.5 py-1 font-semibold transition ${
                  chartView === 'categories' ? 'bg-[#FFFFFF] text-[#4F46E5] shadow-sm' : 'text-[#475569]'
                }`}
              >
                Categories
              </button>
            </div>
          </div>

          {!hasAnyTransactions ? (
            <div className="flex h-64 flex-col items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-5 text-center">
              <p className="text-sm font-semibold text-[#0F172A]">No transactions recorded yet</p>
              <p className="mt-1 max-w-xs text-xs text-[#475569]">
                Add entries in Money or upload a CSV dataset to visualize your monthly cash flow.
              </p>
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={() => onNavigate('Money')} className="btn-primary px-3 py-1.5 text-xs">
                  Go to Money
                </button>
                <button
                  type="button"
                  onClick={() => onOpenInputHub('upload')}
                  className="btn-secondary px-3 py-1.5 text-xs"
                >
                  Upload CSV
                </button>
              </div>
            </div>
          ) : chartView === 'cashflow' ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthly_series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="month" stroke="#64748B" fontSize={11} tickLine={false} />
                  <YAxis stroke="#64748B" fontSize={11} tickLine={false} tickFormatter={(v) => formatInrCompact(Number(v))} />
                  <Tooltip
                    formatter={(val: number) => formatInr(val)}
                    contentStyle={{
                      borderRadius: '0.75rem',
                      borderColor: '#E2E8F0',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="income" name="Income" fill="#059669" radius={[5, 5, 0, 0]} />
                  <Bar dataKey="expenses" name="Expenses" fill="#4F46E5" radius={[5, 5, 0, 0]} />
                  <Bar dataKey="repayments" name="Loan EMIs" fill="#94A3B8" radius={[5, 5, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : category_spending.length === 0 ? (
            <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] text-xs text-[#475569]">
              No category expenses recorded yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-2">
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={category_spending}
                      dataKey="amount"
                      nameKey="category"
                      innerRadius={52}
                      outerRadius={84}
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
              <ul className="space-y-2.5 text-xs">
                {category_spending.slice(0, 6).map((c, idx) => (
                  <li key={c.category} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 truncate">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                      />
                      <span className="truncate font-medium text-[#0F172A]">{c.category}</span>
                    </span>
                    <span className="font-semibold tabular-nums text-[#0F172A]">{formatInr(c.amount)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* F. Ask SpendWise AI Spotlight Card (Right 5 cols) */}
        <div className="assistant-spotlight-card flex flex-col justify-between p-5 lg:col-span-5">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#4F46E5] text-white shadow-sm">
                  <Bot className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#0F172A]">Ask SpendWise AI</h3>
                  <p className="text-[11px] font-medium text-[#4F46E5]">Gemini AI + Chronos-Bolt + Verified Tools</p>
                </div>
              </div>
              <span className="rounded-full bg-[#FFFFFF] px-2.5 py-0.5 text-[11px] font-semibold text-[#3730A3] ring-1 ring-[#DDE5F4]">
                Live Assistant
              </span>
            </div>

            <p className="text-xs leading-relaxed text-[#475569]">
              Ask plain-language questions about your monthly cash flow, savings goals, Chronos-Bolt projections, or
              official Indian government schemes. Answers are grounded strictly in verified backend calculations.
            </p>

            <div className="space-y-2 pt-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B]">Quick Prompts</p>
              {QUICK_AI_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => onOpenChat(prompt)}
                  className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#DDE5F4] bg-[#FFFFFF] px-3 py-2 text-left text-xs font-medium text-[#0F172A] transition hover:border-[#4F46E5] hover:text-[#3730A3]"
                >
                  <span className="truncate">{prompt}</span>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#4F46E5]" />
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onOpenChat()}
            className="btn-indigo mt-4 inline-flex w-full items-center justify-center gap-2 py-2.5 text-sm shadow-sm"
          >
            <Bot className="h-4 w-4" />
            Open Ask SpendWise AI
          </button>
        </div>
      </section>

      {/* D. Concise Key Financial Insights + Recent Activity / Upcoming Commitments */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Financial Insight Highlight */}
        <div className="card-surface flex flex-col justify-between p-5">
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#ECFDF5] text-[#059669]">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#0F172A]">Household Financial Insight</h3>
                  <p className="text-xs text-[#475569]">Stability &amp; monthly surplus check</p>
                </div>
              </div>
              {stability && (
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-bold tabular-nums ${
                    stability.status === 'strong'
                      ? 'bg-[#ECFDF5] text-[#059669]'
                      : stability.status === 'needs_attention'
                        ? 'bg-[#FEF2F2] text-[#DC2626]'
                        : 'bg-[#EEF2FF] text-[#4F46E5]'
                  }`}
                >
                  {stabilityStatusLabel}
                  {stability.overall_score !== null && stability.overall_score !== undefined
                    ? ` · ${stability.overall_score}/100`
                    : ''}
                </span>
              )}
            </div>

            <p className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs leading-relaxed text-[#0F172A]">
              {topInsightText}
            </p>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg border border-[#E2E8F0] p-3">
                <p className="text-[#64748B]">Monthly Commitments</p>
                <p className="mt-0.5 text-sm font-bold tabular-nums text-[#0F172A]">
                  {formatInr(cashflow.total_commitments)}
                </p>
                <p className="text-[11px] text-[#64748B]">
                  EMIs {formatInr(cashflow.monthly_loan_emis)} · Bills {formatInr(cashflow.upcoming_bill_commitments)}
                </p>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] p-3">
                <p className="text-[#64748B]">Formula Basis</p>
                <p className="mt-0.5 text-[11px] font-medium text-[#0F172A]">{cashflow.formula}</p>
                {activeSummary.private_entries_excluded_count > 0 && (
                  <p className="mt-0.5 text-[10px] text-[#64748B]">
                    {activeSummary.private_entries_excluded_count} private entry/entries excluded
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-3">
            <button
              type="button"
              onClick={() => onNavigate('Insights')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#4F46E5] hover:underline"
            >
              View full stability &amp; resilience analysis
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onOpenForecasting}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#059669] hover:underline"
            >
              Chronos-Bolt Forecast
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Recent Activity & Commitments (Clean Tabbed Card Preserving Delete Action) */}
        <div className="card-surface p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#0F172A]">
                {activityTab === 'activity'
                  ? isCsvActive
                    ? 'Recent CSV Monthly Periods'
                    : 'Recent Transactions'
                  : 'Upcoming Bills & EMI Reminders'}
              </h3>
              <p className="text-xs text-[#475569]">
                {activityTab === 'activity'
                  ? isCsvActive
                    ? 'Latest periods from approved CSV data'
                    : 'Deleting a transaction updates all totals'
                  : 'Next scheduled household payments'}
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setActivityTab('activity')}
                className={`rounded-md px-2.5 py-1 font-semibold transition ${
                  activityTab === 'activity' ? 'bg-[#FFFFFF] text-[#4F46E5] shadow-sm' : 'text-[#475569]'
                }`}
              >
                {isCsvActive ? 'CSV Months' : 'Transactions'}
              </button>
              <button
                type="button"
                onClick={() => setActivityTab('commitments')}
                className={`rounded-md px-2.5 py-1 font-semibold transition ${
                  activityTab === 'commitments' ? 'bg-[#FFFFFF] text-[#4F46E5] shadow-sm' : 'text-[#475569]'
                }`}
              >
                Bills &amp; EMIs ({upcoming_commitments.length})
              </button>
            </div>
          </div>

          {activityTab === 'commitments' ? (
            upcoming_commitments.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-6 text-center text-xs text-[#475569]">
                No upcoming bills or active loan EMIs recorded.
              </div>
            ) : (
              <ul className="divide-y divide-[#E2E8F0]">
                {upcoming_commitments.slice(0, 5).map((item) => (
                  <li key={item.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                    <div className="flex items-center gap-2.5">
                      <CalendarClock className="h-4 w-4 shrink-0 text-[#4F46E5]" />
                      <div>
                        <p className="font-semibold text-[#0F172A]">{item.title}</p>
                        <p className="text-[#64748B]">
                          {item.kind === 'emi' ? 'Loan EMI' : 'Bill'} · Due {formatDateShort(item.due_date)}
                          {item.is_autopay ? ' · Auto-pay' : ' · Manual'}
                        </p>
                      </div>
                    </div>
                    <div className="text-right tabular-nums">
                      <p className="font-bold text-[#0F172A]">{formatInr(item.amount)}</p>
                      {item.status === 'overdue' && <span className="font-semibold text-[#DC2626]">Overdue</span>}
                    </div>
                  </li>
                ))}
              </ul>
            )
          ) : isCsvActive && unifiedAnalysis ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[#E2E8F0] text-[#64748B]">
                    <th className="py-2 pr-2">Month</th>
                    <th className="py-2 pr-2 text-right">Income</th>
                    <th className="py-2 pr-2 text-right">Expenses</th>
                    <th className="py-2 text-right">Surplus</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {unifiedAnalysis.monthly_trends.slice(-5).map((m, idx) => (
                    <tr key={String(m.month || idx)}>
                      <td className="py-2 pr-2 font-semibold text-[#0F172A]">{String(m.month)}</td>
                      <td className="py-2 pr-2 text-right text-[#059669]">{formatInr(Number(m.income || 0))}</td>
                      <td className="py-2 pr-2 text-right text-[#0F172A]">{formatInr(Number(m.expenses || 0))}</td>
                      <td
                        className={`py-2 text-right font-semibold ${
                          Number(m.surplus || 0) < 0 ? 'text-[#DC2626]' : 'text-[#059669]'
                        }`}
                      >
                        {m.surplus !== null && m.surplus !== undefined ? formatInr(Number(m.surplus)) : 'Missing'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-3 flex justify-end">
                <button
                  type="button"
                  onClick={() => onNavigate('Insights')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#4F46E5] hover:underline"
                >
                  Inspect all {unifiedAnalysis.monthly_trends.length} months in Insights
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ) : recentTransactions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-6 text-center text-xs text-[#475569]">
              No transactions yet. Record your first salary or expense in Money.
            </div>
          ) : (
            <div>
              <ul className="divide-y divide-[#E2E8F0]">
                {recentTransactions.slice(0, 5).map((tx) => (
                  <li key={tx.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[#0F172A]">
                        {tx.description || tx.category}
                        {tx.is_private && (
                          <span className="ml-1.5 rounded-full bg-[#F1F5F9] px-2 py-0.5 text-[10px] font-medium text-[#475569]">
                            Private
                          </span>
                        )}
                      </p>
                      <p className="text-[#64748B]">
                        {formatDateShort(tx.transaction_date)} · {tx.category} · {tx.member_name || 'Shared'}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2.5 tabular-nums">
                      <span
                        className={`font-bold ${tx.type === 'income' ? 'text-[#059669]' : 'text-[#0F172A]'}`}
                      >
                        {tx.type === 'income' ? '+' : '-'}
                        {formatInr(tx.amount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setTxToDelete(tx)}
                        className="rounded-md p-1 text-[#DC2626] hover:bg-[#FEF2F2]"
                        aria-label={`Delete ${tx.description || tx.category}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="mt-2.5 flex justify-end border-t border-[#E2E8F0] pt-2.5">
                <button
                  type="button"
                  onClick={() => onNavigate('Money')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#4F46E5] hover:underline"
                >
                  Open full Money ledger
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* E. Explore SpendWise Features (Clickable Horizontal Feature Cards) */}
      <section className="space-y-3" aria-label="Explore SpendWise features">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-[#0F172A]">Explore SpendWise Features</h3>
            <p className="text-xs text-[#475569]">Jump directly to any household finance workspace</p>
          </div>
        </div>

        <HorizontalScrollStrip ariaLabel="Explore SpendWise features" itemGapClass="gap-4">
          {featurePreviews.map((feat) => {
            const Icon = feat.icon;
            return (
              <button
                key={feat.id}
                type="button"
                onClick={feat.onClick}
                className="card-surface group/card flex w-64 shrink-0 snap-start flex-col justify-between p-4 text-left transition hover:border-[#4F46E5] hover:shadow-md sm:w-72"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className={`flex h-9 w-9 items-center justify-center rounded-xl ${feat.accent}`}>
                      <Icon className="h-4.5 w-4.5" />
                    </div>
                    <ArrowRight className="h-4 w-4 text-[#94A3B8] transition group-hover/card:translate-x-0.5 group-hover/card:text-[#4F46E5]" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-[#0F172A] group-hover/card:text-[#4F46E5]">{feat.title}</h4>
                    <p className="mt-1 text-xs leading-relaxed text-[#475569]">{feat.description}</p>
                  </div>
                </div>
                <span className="mt-3 text-[11px] font-semibold text-[#4F46E5]">Open workspace →</span>
              </button>
            );
          })}
        </HorizontalScrollStrip>
      </section>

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
