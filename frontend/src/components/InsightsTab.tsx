import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, AlertTriangle, ChevronDown, ChevronUp, Download } from 'lucide-react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import { formatDateShort, formatInr, formatInrCompact } from '../lib/format';
import type { Goal, HouseholdSummary, Loan, ProjectionResponse, UnifiedAnalysisResponse } from '../types/finance';
import { StabilityCard } from './StabilityCard';

interface InsightsTabProps {
  householdId: string;
  summary: HouseholdSummary | null;
  unifiedAnalysis: UnifiedAnalysisResponse | null;
  goals: Goal[];
  loans: Loan[];
  onRunForecast: (horizonMonths: number) => Promise<void>;
}

const CHART_COLORS = ['#16C79A', '#D9B66F', '#26A982', '#E47777', '#5EEAD4', '#66796F'];
const HORIZON_OPTIONS = [3, 6, 12, 24] as const;

type CombinedForecastPoint = {
  month: string;
  kind: 'Historical' | 'Forecast';
  historical_income?: number;
  historical_expenses?: number;
  income_median?: number;
  income_p10?: number;
  income_p90?: number;
  expenses_median?: number;
  expenses_p10?: number;
  expenses_p90?: number;
  cashflow_median?: number;
  cashflow_p10?: number;
  cashflow_p90?: number;
  cashflow_range?: [number, number];
};

export const InsightsTab: React.FC<InsightsTabProps> = ({
  householdId,
  summary,
  unifiedAnalysis,
  goals,
  loans,
  onRunForecast,
}) => {
  const [forecastBusy, setForecastBusy] = useState(false);
  const [forecastHorizon, setForecastHorizon] = useState(12);
  const [forecastErr, setForecastErr] = useState<string | null>(null);
  const [showAllFormulas, setShowAllFormulas] = useState(false);
  const [expandedResilienceKeys, setExpandedResilienceKeys] = useState<Record<string, boolean>>({});
  const [trendView, setTrendView] = useState<'chart' | 'table'>('chart');
  const [showForecastTable, setShowForecastTable] = useState(false);
  const [showUncertaintyGuide, setShowUncertaintyGuide] = useState(false);
  const [showFiveYearAssumptions, setShowFiveYearAssumptions] = useState(false);
  const [showScenarioInputs, setShowScenarioInputs] = useState(true);

  const [initialSavings, setInitialSavings] = useState('250000');
  const [monthlyContribution, setMonthlyContribution] = useState('20000');
  const [stepUpPct, setStepUpPct] = useState('5');
  const [returnPct, setReturnPct] = useState('7.5');
  const [inflationPct, setInflationPct] = useState('5.0');
  const [projection, setProjection] = useState<ProjectionResponse | null>(null);
  const [scenarioErr, setScenarioErr] = useState<string | null>(null);
  const [scenarioBusy, setScenarioBusy] = useState(false);

  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const activeSummary = unifiedAnalysis?.summary_compatible || summary;
  const isCsvActive = unifiedAnalysis?.session.data_source === 'csv_upload';

  const runProjection = async () => {
    const init = Number(initialSavings || 0);
    const monthly = Number(monthlyContribution || 0);
    const step = Number(stepUpPct || 0);
    const ret = Number(returnPct || 0);
    const inf = Number(inflationPct || 0);
    if (
      !Number.isFinite(init) ||
      init < 0 ||
      !Number.isFinite(monthly) ||
      monthly < 0 ||
      !Number.isFinite(step) ||
      step < 0 ||
      step > 50 ||
      !Number.isFinite(ret) ||
      ret < 0 ||
      ret > 30 ||
      !Number.isFinite(inf) ||
      inf < 0 ||
      inf > 25
    ) {
      setScenarioErr('Enter valid non-negative savings, step-up (0–50%), return (0–30%), and inflation (0–25%).');
      return;
    }
    setScenarioErr(null);
    setScenarioBusy(true);
    try {
      const res = await api.calculateProjections(householdId, {
        initial_savings: init,
        monthly_contribution: monthly,
        annual_contribution_step_up_pct: step,
        assumed_annual_return_pct: ret,
        assumed_inflation_pct: inf,
      });
      setProjection(res);
    } catch (err) {
      setScenarioErr(err instanceof Error ? err.message : 'Unable to update savings scenarios.');
    } finally {
      setScenarioBusy(false);
    }
  };

  useEffect(() => {
    if (activeSummary) {
      const savedTotal = activeSummary.goals_overview.total_saved || 0;
      const surplus = Math.max(5000, activeSummary.cashflow.available_balance || 0);
      setInitialSavings(String(Math.round(savedTotal)));
      setMonthlyContribution(String(Math.round(surplus)));
    }
  }, [activeSummary, unifiedAnalysis?.session.session_id]);

  useEffect(() => {
    runProjection();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [householdId]);

  const handleRunForecast = async () => {
    setForecastBusy(true);
    setForecastErr(null);
    try {
      await onRunForecast(forecastHorizon);
    } catch (err) {
      setForecastErr(err instanceof Error ? err.message : 'Unable to generate forecast right now.');
    } finally {
      setForecastBusy(false);
    }
  };

  const handleDownloadReport = async () => {
    setDownloading(true);
    setDownloadError(null);
    try {
      const blob = await api.downloadReport(householdId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `spendwise-household-report-${householdId.slice(0, 8)}.md`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : 'Unable to download household report.');
    } finally {
      setDownloading(false);
    }
  };

  const combinedForecastSeries = useMemo<CombinedForecastPoint[]>(() => {
    const forecastData = unifiedAnalysis?.forecast;
    if (!forecastData || forecastData.status !== 'ok') return [];
    const points: CombinedForecastPoint[] = [];
    const histInc = forecastData.income_forecast?.historical || [];
    const histExp = forecastData.expense_forecast?.historical || [];

    histInc.forEach((pt, idx) => {
      points.push({
        month: pt.month,
        kind: 'Historical',
        historical_income: pt.value,
        historical_expenses: histExp[idx]?.value,
      });
    });

    forecastData.income_forecast?.forecast.forEach((pt, idx) => {
      const exp = forecastData.expense_forecast?.forecast[idx];
      const cf = forecastData.cashflow_forecast?.forecast[idx];
      points.push({
        month: pt.month,
        kind: 'Forecast',
        income_median: pt.median,
        income_p10: pt.lower_p10,
        income_p90: pt.upper_p90,
        expenses_median: exp?.median ?? 0,
        expenses_p10: exp?.lower_p10,
        expenses_p90: exp?.upper_p90,
        cashflow_median: cf?.median ?? 0,
        cashflow_p10: cf?.lower_p10,
        cashflow_p90: cf?.upper_p90,
        cashflow_range: cf ? [cf.lower_p10, cf.upper_p90] : undefined,
      });
    });
    return points;
  }, [unifiedAnalysis?.forecast]);

  if (!activeSummary) {
    return (
      <div className="card-surface p-8 text-center text-sm text-[#91A49A]">
        Loading financial insights...
      </div>
    );
  }

  const activeLoans = loans.filter((l) => l.status === 'active');
  const totalDebtOutstanding = isCsvActive
    ? Number(unifiedAnalysis?.loan_analysis.total_outstanding_principal || 0)
    : activeLoans.reduce((acc, l) => acc + l.outstanding_principal, 0);

  const emiIncomeRatioPct =
    activeSummary.cashflow.confirmed_income > 0
      ? Math.round((activeSummary.cashflow.monthly_loan_emis / activeSummary.cashflow.confirmed_income) * 100)
      : 0;

  const totalCategoryExpenses = activeSummary.category_spending.reduce((acc, c) => acc + c.amount, 0);

  const forecastData = unifiedAnalysis?.forecast;
  const displaySourceName = (
    unifiedAnalysis?.session.session_name || activeSummary.household_name
  ).replace(/\s*\(Demo\)/gi, '');

  const fiveYearRow = projection?.yearly_series.find((y) => y.year === 5) || null;

  return (
    <div className="space-y-4">
      {/* 1. Insights Header (My-ui.docx Page 2) */}
      <section aria-label="Insights header" className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-xl font-bold tracking-tight text-[#E7F0EA] sm:text-2xl">Insights</h2>
          <p className="text-xs text-[#91A49A] [overflow-wrap:anywhere]">
            Key metrics, stability checks, and projections for {isCsvActive ? displaySourceName : activeSummary.period_label}
          </p>
        </div>

        <button
          type="button"
          disabled={downloading}
          onClick={handleDownloadReport}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#16C79A]/40 bg-[#121E19] px-3.5 py-2 text-xs font-semibold text-[#16C79A] transition-colors hover:bg-[#172720] disabled:opacity-50"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{downloading ? 'Preparing...' : 'Download Report'}</span>
        </button>
      </section>

      {downloadError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-[#E47777]/40 bg-[#E47777]/10 px-4 py-3 text-xs text-[#E47777]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{downloadError}</span>
        </div>
      )}

      {/* 2. Top 3 Dark KPI Cards */}
      <section aria-label="Key financial indicators" className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="card-surface p-4">
          <p className="text-[11px] font-medium text-[#91A49A]">Annualized Net Surplus</p>
          <p
            className={`mt-1 text-2xl font-bold tabular-nums ${
              activeSummary.cashflow.available_balance < 0 ? 'text-[#E47777]' : 'text-[#16C79A]'
            }`}
          >
            {formatInr(activeSummary.cashflow.available_balance * 12)}
            <span className="ml-1 text-xs font-medium text-[#66796F]">/ yr</span>
          </p>
          <p className="mt-1 text-[11px] text-[#66796F] tabular-nums">
            12 x current monthly surplus ({formatInr(activeSummary.cashflow.available_balance)})
          </p>
        </div>

        <div className="card-surface p-4">
          <p className="text-[11px] font-medium text-[#91A49A]">Active Debt Outstanding</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[#E7F0EA]">{formatInr(totalDebtOutstanding)}</p>
          <p className="mt-1 text-[11px] text-[#66796F] tabular-nums">
            Monthly EMIs: {formatInr(activeSummary.cashflow.monthly_loan_emis)} ({emiIncomeRatioPct}% of income)
          </p>
        </div>

        <div className="card-surface p-4">
          <p className="text-[11px] font-medium text-[#91A49A]">Goal Progress Total</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[#16C79A]">
            {activeSummary.goals_overview.overall_progress_percent}%
          </p>
          <p className="mt-1 text-[11px] text-[#66796F] tabular-nums">
            {formatInr(activeSummary.goals_overview.total_saved)} of{' '}
            {formatInr(activeSummary.goals_overview.total_target)} ·{' '}
            {isCsvActive ? activeSummary.goals_overview.total_goals : goals.length} goal(s)
          </p>
        </div>
      </section>

      {/* 3. Financial Stability */}
      {unifiedAnalysis && <StabilityCard assessment={unifiedAnalysis.stability_assessment} />}

      {/* 4. Financial Resilience Checks (Structured Expandable Rows — My-ui.docx Page 2) */}
      <section aria-label="Financial resilience" className="card-surface p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#24372E] pb-3">
          <div>
            <h3 className="text-sm font-semibold text-[#E7F0EA]">Financial Resilience Checks</h3>
            <p className="text-[11px] text-[#66796F]">Calculated ratios with formulas available on expand</p>
          </div>
          <button
            type="button"
            aria-expanded={showAllFormulas}
            onClick={() => setShowAllFormulas((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#16C79A] hover:underline"
          >
            <span>{showAllFormulas ? 'Collapse all' : 'Expand all'}</span>
            {showAllFormulas ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>

        <ul className="divide-y divide-[#1D2E26]">
          {activeSummary.resilience_indicators.map((ind) => {
            const isRowOpen = showAllFormulas || Boolean(expandedResilienceKeys[ind.name]);
            const pillClass =
              ind.status === 'needs_attention'
                ? 'border-[#E47777]/35 bg-[#E47777]/15 text-[#E47777]'
                : ind.status === 'healthy'
                  ? 'border-[#16C79A]/35 bg-[#16C79A]/15 text-[#16C79A]'
                  : 'border-[#D9B66F]/35 bg-[#D9B66F]/15 text-[#D9B66F]';
            return (
              <li key={ind.name} className="py-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-[#E7F0EA]">{ind.name}</span>
                  <div className="flex items-center gap-3">
                    <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold tabular-nums ${pillClass}`}>
                      {ind.value_display}
                    </span>
                    <button
                      type="button"
                      aria-expanded={isRowOpen}
                      onClick={() =>
                        setExpandedResilienceKeys((prev) => ({
                          ...prev,
                          [ind.name]: !Boolean(prev[ind.name]),
                        }))
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#91A49A] hover:text-[#16C79A]"
                    >
                      <span>View analysis</span>
                      {isRowOpen ? (
                        <ChevronUp className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3 w-3" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>
                {isRowOpen && (
                  <p className="mt-2 rounded-md bg-[#172720] px-3 py-2 text-[11px] leading-snug text-[#91A49A]">
                    <strong className="text-[#E7F0EA]">Formula:</strong> {ind.formula} · {ind.caveat}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {/* 5. Income vs Expenses & EMIs + Spending by Category Charts */}
      <section aria-label="Income, expenses, and category breakdown" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="card-surface space-y-3 p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#E7F0EA]">Income vs. Expenses &amp; EMIs</h3>
            <div role="group" aria-label="Trend view toggle" className="inline-flex rounded-lg border border-[#24372E] bg-[#172720] p-0.5">
              {(
                [
                  ['chart', 'Chart'],
                  ['table', 'Table'],
                ] as const
              ).map(([view, label]) => (
                <button
                  key={view}
                  type="button"
                  onClick={() => setTrendView(view)}
                  aria-pressed={trendView === view}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                    trendView === view ? 'bg-[#121E19] text-[#16C79A]' : 'text-[#91A49A] hover:text-[#E7F0EA]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {trendView === 'chart' ? (
            <div className="h-60 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={activeSummary.monthly_series} margin={{ top: 6, right: 6, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#24372E" vertical={false} />
                  <XAxis dataKey="month" stroke="#66796F" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke="#66796F" fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => formatInrCompact(Number(v))} />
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
          ) : (
            <div className="max-h-60 overflow-auto">
              <table className="w-full text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[#24372E] text-[#66796F]">
                    <th className="py-2 pr-2 font-medium">Month</th>
                    <th className="py-2 pr-2 text-right font-medium">Income</th>
                    <th className="py-2 pr-2 text-right font-medium">Expenses</th>
                    <th className="py-2 pr-2 text-right font-medium">EMIs</th>
                    <th className="py-2 text-right font-medium">Balance</th>
                    {isCsvActive && <th className="py-2 pl-2 text-right font-medium">Savings Bal.</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1D2E26]">
                  {isCsvActive && unifiedAnalysis && unifiedAnalysis.monthly_trends.length > 0
                    ? unifiedAnalysis.monthly_trends.map((m, idx) => (
                        <tr key={String(m.month || idx)}>
                          <td className="py-2 pr-2 font-semibold text-[#E7F0EA]">{String(m.month)}</td>
                          <td className="py-2 pr-2 text-right text-[#16C79A]">{formatInr(Number(m.income || 0))}</td>
                          <td className="py-2 pr-2 text-right text-[#E47777]">{formatInr(Number(m.expenses || 0))}</td>
                          <td className="py-2 pr-2 text-right text-[#91A49A]">{formatInr(Number(m.repayments || 0))}</td>
                          <td
                            className={`py-2 text-right font-semibold ${
                              Number(m.surplus || 0) < 0 ? 'text-[#E47777]' : 'text-[#16C79A]'
                            }`}
                          >
                            {m.surplus !== null && m.surplus !== undefined ? formatInr(Number(m.surplus)) : '—'}
                          </td>
                          <td className="py-2 pl-2 text-right text-[#E7F0EA]">
                            {m.savings_balance !== null && m.savings_balance !== undefined
                              ? formatInr(Number(m.savings_balance))
                              : '—'}
                          </td>
                        </tr>
                      ))
                    : activeSummary.monthly_series.map((m) => {
                        const rowSurplus = m.income - m.expenses - m.repayments;
                        return (
                          <tr key={m.month}>
                            <td className="py-2 pr-2 font-semibold text-[#E7F0EA]">{m.month}</td>
                            <td className="py-2 pr-2 text-right text-[#16C79A]">{formatInr(m.income)}</td>
                            <td className="py-2 pr-2 text-right text-[#E47777]">{formatInr(m.expenses)}</td>
                            <td className="py-2 pr-2 text-right text-[#91A49A]">{formatInr(m.repayments)}</td>
                            <td
                              className={`py-2 text-right font-semibold ${
                                rowSurplus < 0 ? 'text-[#E47777]' : 'text-[#16C79A]'
                              }`}
                            >
                              {formatInr(rowSurplus)}
                            </td>
                          </tr>
                        );
                      })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card-surface space-y-3 p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#E7F0EA]">Spending by Category</h3>
            <span className="text-[11px] text-[#66796F]">Shared</span>
          </div>

          {activeSummary.category_spending.length === 0 ? (
            <div className="flex h-60 items-center justify-center text-xs text-[#66796F]">
              No category expenses recorded yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-2">
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={activeSummary.category_spending}
                      dataKey="amount"
                      nameKey="category"
                      innerRadius={48}
                      outerRadius={78}
                      paddingAngle={2}
                      stroke="none"
                    >
                      {activeSummary.category_spending.map((entry, idx) => (
                        <Cell key={entry.category} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val: number) => formatInr(val)}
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
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="space-y-2 text-xs">
                {activeSummary.category_spending.slice(0, 6).map((c, idx) => {
                  const pct = totalCategoryExpenses > 0 ? Math.round((c.amount / totalCategoryExpenses) * 100) : 0;
                  return (
                    <li key={c.category} className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                        />
                        <span className="truncate font-medium text-[#91A49A]">{c.category}</span>
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums text-[#E7F0EA]">
                        {formatInr(c.amount)} ({pct}%)
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </section>

      {/* 6. Upcoming Risks & Loans Overview */}
      <section aria-label="Upcoming bills and loans" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="card-surface space-y-3 p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#E7F0EA]">What Needs Attention</h3>
          </div>

          {activeSummary.cashflow.available_balance < 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-[#E47777]/40 bg-[#E47777]/10 p-3 text-xs text-[#E47777]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                Spending and commitments exceed income by{' '}
                {formatInr(Math.abs(activeSummary.cashflow.available_balance))}.
              </span>
            </div>
          )}

          {activeSummary.upcoming_commitments.length === 0 ? (
            <p className="text-xs text-[#66796F]">No overdue or upcoming bills flagged right now.</p>
          ) : (
            <ul className="divide-y divide-[#1D2E26]">
              {activeSummary.upcoming_commitments.slice(0, 5).map((item) => {
                const isOverdue = item.status.toLowerCase() === 'overdue';
                return (
                  <li key={item.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-[#E7F0EA]">{item.title}</p>
                      <p className="text-[#66796F]">Due {formatDateShort(item.due_date)}</p>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className="font-semibold text-[#E7F0EA]">{formatInr(item.amount)}</p>
                      {isOverdue && <span className="font-semibold text-[#E47777]">Overdue</span>}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {unifiedAnalysis && unifiedAnalysis.calculation_warnings.length > 0 && (
            <div className="space-y-1 border-t border-[#24372E] pt-2 text-xs text-[#D9B66F]">
              {unifiedAnalysis.calculation_warnings.map((w, idx) => (
                <p key={idx}>• {w}</p>
              ))}
            </div>
          )}
        </div>

        <div className="card-surface space-y-3 p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[#E7F0EA]">Loans &amp; Monthly EMIs</h3>
            <span className="text-xs font-semibold text-[#16C79A] tabular-nums">
              {emiIncomeRatioPct}% of income
            </span>
          </div>

          <div className="grid grid-cols-2 gap-4 border-b border-[#24372E] pb-3">
            <div>
              <p className="text-xs text-[#91A49A]">Monthly EMIs</p>
              <p className="text-lg font-bold tabular-nums text-[#E7F0EA]">
                {formatInr(activeSummary.cashflow.monthly_loan_emis)}/mo
              </p>
            </div>
            <div>
              <p className="text-xs text-[#91A49A]">Total Loan Left</p>
              <p className="text-lg font-bold tabular-nums text-[#E7F0EA]">{formatInr(totalDebtOutstanding)}</p>
            </div>
          </div>

          {!isCsvActive && activeLoans.length > 0 ? (
            <ul className="divide-y divide-[#1D2E26]">
              {activeLoans.map((loan) => (
                <li key={loan.id} className="flex items-center justify-between gap-3 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[#E7F0EA]">
                      {loan.lender_name} · {loan.loan_type}
                    </p>
                    <p className="text-[#66796F]">
                      {loan.annual_interest_rate}% · {loan.remaining_months} months left
                    </p>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <p className="font-semibold text-[#E7F0EA]">{formatInr(loan.emi_amount)}/mo</p>
                    <p className="text-[#66796F]">Left: {formatInr(loan.outstanding_principal)}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-[#66796F]">
              {isCsvActive
                ? 'CSV figures include monthly loan EMIs from uploaded records.'
                : 'No active loans recorded.'}
            </p>
          )}
        </div>
      </section>

      {/* 7. Statistical Forecast (Chronos-Bolt) (My-ui.docx Page 2) */}
      {unifiedAnalysis && (
        <section id="chronos-forecast" aria-label="Financial forecast" className="card-surface space-y-4 p-5">
          <div className="flex flex-col justify-between gap-3 border-b border-[#24372E] pb-3.5 lg:flex-row lg:items-center">
            <div>
              <h3 className="text-sm font-semibold text-[#E7F0EA]">
                Statistical Forecast (Chronos-Bolt) · {forecastHorizon} Months
              </h3>
              <p className="text-[11px] text-[#91A49A]">{unifiedAnalysis.forecast_readiness.reason}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
              <div
                className="inline-flex rounded-lg border border-[#24372E] bg-[#172720] p-0.5"
                role="group"
                aria-label="Forecast horizon selector"
              >
                {HORIZON_OPTIONS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    disabled={!unifiedAnalysis.forecast_readiness.supported || forecastBusy}
                    onClick={() => setForecastHorizon(m)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                      forecastHorizon === m ? 'bg-[#121E19] text-[#16C79A]' : 'text-[#91A49A] hover:text-[#E7F0EA]'
                    }`}
                  >
                    {m}M
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={!unifiedAnalysis.forecast_readiness.supported || forecastBusy}
                onClick={handleRunForecast}
                className="btn-primary px-3.5 py-1.5 text-xs"
              >
                {forecastBusy ? 'Generating...' : 'Generate Forecast'}
              </button>
            </div>
          </div>

          {!unifiedAnalysis.forecast_readiness.supported && unifiedAnalysis.forecast_readiness.limitations.length > 0 && (
            <div className="space-y-1 text-xs text-[#91A49A]">
              {unifiedAnalysis.forecast_readiness.limitations.map((lim, idx) => (
                <p key={idx}>• {lim}</p>
              ))}
            </div>
          )}

          {unifiedAnalysis.forecast_readiness.supported && (!forecastData || forecastData.status !== 'ok') && (
            <p className="rounded-lg border border-[#24372E] bg-[#172720] px-4 py-3 text-center text-xs text-[#91A49A]">
              Select a horizon (3, 6, 12, or 24 months) and click <strong className="text-[#E7F0EA]">Generate Forecast</strong> to run Chronos-Bolt inference on your active dataset.
            </p>
          )}

          {forecastErr && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[#E47777]/40 bg-[#E47777]/10 p-3 text-xs text-[#E47777]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{forecastErr}</span>
            </div>
          )}

          {forecastData && forecastData.status === 'ok' && combinedForecastSeries.length > 0 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {[
                  { title: 'Expected Income', block: forecastData.income_forecast, color: 'text-[#16C79A]' },
                  { title: 'Expected Expenses', block: forecastData.expense_forecast, color: 'text-[#E47777]' },
                  { title: 'Expected Balance Left', block: forecastData.cashflow_forecast, color: 'text-[#E7F0EA]' },
                ].map(({ title, block, color }) => {
                  if (!block) return null;
                  const nextFc = block.forecast[0];
                  return (
                    <div key={title} className="card-subtle p-3">
                      <p className="text-[11px] font-medium text-[#91A49A]">{title}</p>
                      <p className={`mt-0.5 text-lg font-bold tabular-nums ${color}`}>
                        {nextFc ? `${formatInr(nextFc.median)}/mo` : '—'}
                      </p>
                      {nextFc && (
                        <p className="text-[11px] text-[#66796F] tabular-nums">
                          Range: {formatInr(nextFc.lower_p10)} – {formatInr(nextFc.upper_p90)}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={combinedForecastSeries} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#24372E" vertical={false} />
                    <XAxis dataKey="month" stroke="#66796F" fontSize={11} tickLine={false} axisLine={false} />
                    <YAxis stroke="#66796F" fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => formatInrCompact(Number(v))} />
                    <Tooltip
                      formatter={(val: unknown) =>
                        Array.isArray(val)
                          ? `${formatInr(Number(val[0]))} – ${formatInr(Number(val[1]))}`
                          : formatInr(Number(val))
                      }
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
                    <Legend wrapperStyle={{ fontSize: '11px', color: '#91A49A' }} />
                    <Area
                      type="monotone"
                      dataKey="cashflow_range"
                      name="Possible Range (p10-p90)"
                      fill="#16C79A"
                      stroke="none"
                      fillOpacity={0.14}
                    />
                    <Line
                      type="monotone"
                      dataKey="historical_income"
                      name="Past Income"
                      stroke="#16C79A"
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="historical_expenses"
                      name="Past Expenses"
                      stroke="#E47777"
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      type="monotone"
                      dataKey="income_median"
                      name="Forecast Income"
                      stroke="#26A982"
                      strokeWidth={2.2}
                      strokeDasharray="5 4"
                    />
                    <Line
                      type="monotone"
                      dataKey="expenses_median"
                      name="Forecast Expenses"
                      stroke="#D9B66F"
                      strokeWidth={2}
                      strokeDasharray="5 4"
                    />
                    <Line
                      type="monotone"
                      dataKey="cashflow_median"
                      name="Forecast Balance"
                      stroke="#E7F0EA"
                      strokeWidth={2}
                      strokeDasharray="3 3"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#24372E] pt-3 text-xs">
                <div className="flex flex-wrap gap-4">
                  <button
                    type="button"
                    aria-expanded={showForecastTable}
                    onClick={() => setShowForecastTable((v) => !v)}
                    className="font-semibold text-[#16C79A] hover:underline"
                  >
                    {showForecastTable ? 'Hide monthly table' : 'Monthly table'}
                  </button>
                  <button
                    type="button"
                    aria-expanded={showUncertaintyGuide}
                    onClick={() => setShowUncertaintyGuide((v) => !v)}
                    className="font-semibold text-[#91A49A] hover:text-[#E7F0EA]"
                  >
                    {showUncertaintyGuide ? 'Hide range note' : 'About forecast ranges'}
                  </button>
                </div>
                <span className="text-[11px] text-[#66796F]">Estimates from past records, not guaranteed.</span>
              </div>

              {showUncertaintyGuide && (
                <p className="rounded-lg border border-[#24372E] bg-[#172720] p-3 text-xs text-[#91A49A]">
                  <strong className="text-[#E7F0EA]">Ranges:</strong> Lower (p10) reflects tighter months, Middle (p50) is the typical trend, and Higher (p90) reflects favorable months.
                </p>
              )}

              {showForecastTable && (
                <div className="max-h-64 overflow-auto rounded-lg border border-[#24372E]">
                  <table className="w-full min-w-[540px] text-left text-xs tabular-nums">
                    <thead className="bg-[#172720]">
                      <tr className="border-b border-[#24372E] text-[#91A49A]">
                        <th className="px-3 py-2 font-medium">Month</th>
                        <th className="px-3 py-2 font-medium">Type</th>
                        <th className="px-3 py-2 text-right font-medium">Income</th>
                        <th className="px-3 py-2 text-right font-medium">Expenses</th>
                        <th className="px-3 py-2 text-right font-medium">Balance</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#1D2E26]">
                      {combinedForecastSeries.map((row) => (
                        <tr key={`${row.kind}-${row.month}`}>
                          <td className="px-3 py-2 font-semibold text-[#E7F0EA]">{row.month}</td>
                          <td className="px-3 py-2 text-[#91A49A]">{row.kind === 'Historical' ? 'Actual' : 'Estimate'}</td>
                          <td className="px-3 py-2 text-right text-[#16C79A]">
                            {row.kind === 'Historical'
                              ? formatInr(row.historical_income || 0)
                              : formatInr(row.income_median || 0)}
                          </td>
                          <td className="px-3 py-2 text-right text-[#E47777]">
                            {row.kind === 'Historical'
                              ? formatInr(row.historical_expenses || 0)
                              : formatInr(row.expenses_median || 0)}
                          </td>
                          <td className="px-3 py-2 text-right text-[#91A49A]">
                            {row.kind === 'Historical'
                              ? formatInr((row.historical_income || 0) - (row.historical_expenses || 0))
                              : `${formatInr(row.cashflow_median || 0)} (${formatInr(row.cashflow_p10 || 0)}–${formatInr(row.cashflow_p90 || 0)})`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {forecastData.five_year_projection && forecastData.five_year_projection.yearly_series.length > 0 && (
                <div className="space-y-2 border-t border-[#24372E] pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#E7F0EA]">5-Year Savings Outlook</p>
                    <button
                      type="button"
                      aria-expanded={showFiveYearAssumptions}
                      onClick={() => setShowFiveYearAssumptions((v) => !v)}
                      className="text-xs font-semibold text-[#16C79A] hover:underline"
                    >
                      {showFiveYearAssumptions ? 'Hide assumptions' : 'Assumptions'}
                    </button>
                  </div>
                  {showFiveYearAssumptions && forecastData.five_year_projection.assumptions.length > 0 && (
                    <ul className="list-disc space-y-0.5 pl-4 text-xs text-[#91A49A]">
                      {forecastData.five_year_projection.assumptions.map((a, idx) => (
                        <li key={idx}>{a}</li>
                      ))}
                    </ul>
                  )}
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[420px] text-left text-xs tabular-nums">
                      <thead>
                        <tr className="border-b border-[#24372E] text-[#66796F]">
                          <th className="py-1.5 pr-3 font-medium">Year</th>
                          <th className="py-1.5 pr-3 text-right font-medium">Put In</th>
                          <th className="py-1.5 pr-3 text-right font-medium">Estimated Value</th>
                          <th className="py-1.5 text-right font-medium">Today&apos;s Value</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1D2E26]">
                        {forecastData.five_year_projection.yearly_series.map((row) => (
                          <tr key={row.year}>
                            <td className="py-1.5 pr-3 font-semibold text-[#E7F0EA]">Year {row.year}</td>
                            <td className="py-1.5 pr-3 text-right text-[#91A49A]">{formatInr(row.total_contributed)}</td>
                            <td className="py-1.5 pr-3 text-right font-semibold text-[#16C79A]">
                              {formatInr(row.estimated_nominal_value)}
                            </td>
                            <td className="py-1.5 text-right text-[#E7F0EA]">
                              {formatInr(row.estimated_real_value)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {forecastData && forecastData.status !== 'ok' && (
            <p className="text-xs text-[#91A49A]">
              <strong className="text-[#D9B66F]">{forecastData.status}:</strong> {forecastData.trend_summary}
            </p>
          )}
        </section>
      )}

      {/* 8. 1-Year & 10-Year Savings Scenarios (My-ui.docx Page 2) */}
      <section aria-label="Savings scenarios" className="card-surface space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#24372E] pb-3">
          <div>
            <h3 className="text-sm font-semibold text-[#E7F0EA]">1-Year &amp; 10-Year Savings Scenarios</h3>
            <p className="text-[11px] text-[#66796F]">
              Editable assumptions — estimates only, never guarantees ({returnPct}% assumed return)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded bg-[#172720] px-2 py-0.5 text-[10px] font-medium text-[#91A49A]">
              Estimated
            </span>
            <button
              type="button"
              onClick={() => setShowScenarioInputs((v) => !v)}
              className="btn-secondary px-2.5 py-1 text-xs"
            >
              {showScenarioInputs ? 'Hide inputs' : 'Adjust inputs'}
            </button>
          </div>
        </div>

        {showScenarioInputs && (
          <div className="grid grid-cols-2 gap-3 rounded-lg border border-[#24372E] bg-[#172720] p-3 lg:grid-cols-6">
            <div>
              <label htmlFor="sc-initial" className="mb-1 block text-[11px] text-[#91A49A]">
                Initial Savings
              </label>
              <input
                id="sc-initial"
                type="number"
                min="0"
                className="input-field"
                value={initialSavings}
                onChange={(e) => setInitialSavings(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="sc-monthly" className="mb-1 block text-[11px] text-[#91A49A]">
                Monthly Saving
              </label>
              <input
                id="sc-monthly"
                type="number"
                min="0"
                className="input-field"
                value={monthlyContribution}
                onChange={(e) => setMonthlyContribution(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="sc-stepup" className="mb-1 block text-[11px] text-[#91A49A]">
                Step-up (%)
              </label>
              <input
                id="sc-stepup"
                type="number"
                min="0"
                max="50"
                className="input-field"
                value={stepUpPct}
                onChange={(e) => setStepUpPct(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="sc-return" className="mb-1 block text-[11px] text-[#91A49A]">
                Return (%)
              </label>
              <input
                id="sc-return"
                type="number"
                min="0"
                max="30"
                step="0.5"
                className="input-field"
                value={returnPct}
                onChange={(e) => setReturnPct(e.target.value)}
              />
            </div>

            <div>
              <label htmlFor="sc-inflation" className="mb-1 block text-[11px] text-[#91A49A]">
                Inflation (%)
              </label>
              <input
                id="sc-inflation"
                type="number"
                min="0"
                max="25"
                step="0.5"
                className="input-field"
                value={inflationPct}
                onChange={(e) => setInflationPct(e.target.value)}
              />
            </div>

            <div className="flex items-end">
              <button
                type="button"
                disabled={scenarioBusy}
                onClick={runProjection}
                className="btn-primary w-full px-3 py-2 text-xs"
              >
                {scenarioBusy ? 'Updating...' : 'Update'}
              </button>
            </div>
          </div>
        )}

        {scenarioErr && (
          <p role="alert" className="text-xs text-[#E47777]">
            {scenarioErr}
          </p>
        )}

        {projection && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              <div className="card-subtle p-3.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[#66796F]">1-Year Scenario</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-[#16C79A]">
                  {formatInr(projection.one_year.estimated_nominal_value)}
                </p>
                <p className="mt-0.5 text-[11px] text-[#91A49A] tabular-nums">
                  Contributed {formatInr(projection.one_year.total_contributed)} · Real {formatInr(projection.one_year.estimated_real_value)}
                </p>
              </div>

              {fiveYearRow && (
                <div className="card-subtle p-3.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#66796F]">5-Year Scenario</p>
                  <p className="mt-1 text-xl font-bold tabular-nums text-[#E7F0EA]">
                    {formatInr(fiveYearRow.estimated_nominal_value)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#91A49A] tabular-nums">
                    Contributed {formatInr(fiveYearRow.total_contributed)} · Real {formatInr(fiveYearRow.estimated_real_value)}
                  </p>
                </div>
              )}

              <div className="card-subtle p-3.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[#66796F]">10-Year Scenario</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-[#16C79A]">
                  {formatInr(projection.ten_year.estimated_nominal_value)}
                </p>
                <p className="mt-0.5 text-[11px] text-[#91A49A] tabular-nums">
                  Contributed {formatInr(projection.ten_year.total_contributed)} · Real {formatInr(projection.ten_year.estimated_real_value)}
                </p>
              </div>
            </div>

            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={projection.yearly_series} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#24372E" vertical={false} />
                  <XAxis dataKey="year" tickFormatter={(y) => `Yr ${y}`} stroke="#66796F" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke="#66796F" fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v) => formatInrCompact(Number(v))} />
                  <Tooltip
                    formatter={(val: number) => formatInr(val)}
                    labelFormatter={(y) => `Year ${y}`}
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
                  <Legend wrapperStyle={{ fontSize: '11px', color: '#91A49A' }} />
                  <Line type="monotone" dataKey="estimated_nominal_value" name="Estimated Value" stroke="#16C79A" strokeWidth={2.2} dot={{ r: 2.5, fill: '#16C79A' }} />
                  <Line type="monotone" dataKey="estimated_real_value" name="Today's Value" stroke="#D9B66F" strokeWidth={2} />
                  <Line type="monotone" dataKey="total_contributed" name="Put In" stroke="#66796F" strokeDasharray="4 4" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
