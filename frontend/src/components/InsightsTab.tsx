import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Download,
  HelpCircle,
  Info,
  Landmark,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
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

const CHART_COLORS = ['#0F7A55', '#0B1F3A', '#42546D', '#2E6F5E', '#6B7E99', '#9FB0C7'];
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
  const [trendView, setTrendView] = useState<'chart' | 'table'>('chart');
  const [showForecastTable, setShowForecastTable] = useState(false);
  const [showFiveYearAssumptions, setShowFiveYearAssumptions] = useState(false);

  // Editable 1-Year & 10-Year Scenario Controls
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
      setScenarioErr(err instanceof Error ? err.message : 'Unable to update scenarios right now.');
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
      <div className="card-surface p-8 text-center text-sm text-[#42546D]">
        Loading overall household insights and forecasts...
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

  const concernsCount =
    activeSummary.upcoming_commitments.length +
    (activeSummary.cashflow.available_balance < 0 ? 1 : 0) +
    (unifiedAnalysis?.calculation_warnings.length || 0);

  return (
    <div className="space-y-6">
      {/* 1. Header, Data Provenance Legend & Report Download */}
      <section aria-label="Insights header" className="card-surface space-y-4 p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div className="min-w-0 space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#0F7A55]">
              {isCsvActive ? `Uploaded CSV Insights · ${displaySourceName}` : `Manual Ledger Insights · ${activeSummary.period_label}`}
            </p>
            <h2 className="text-2xl font-bold text-[#0B1F3A] [overflow-wrap:anywhere]">
              Household Financial Insights &amp; Outlook
            </h2>
            <p className="max-w-3xl text-sm text-[#42546D]">
              {unifiedAnalysis?.value_provenance_note || activeSummary.value_labels_note}
            </p>
          </div>

          <button
            type="button"
            disabled={downloading}
            onClick={handleDownloadReport}
            className="btn-primary inline-flex shrink-0 items-center justify-center gap-2 px-4 py-2.5 text-sm"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>{downloading ? 'Preparing Report...' : 'Download Household Report'}</span>
          </button>
        </div>

        {/* Provenance Key: Clearly distinguish Recorded vs Calculated vs Forecast vs Scenario */}
        <div className="grid grid-cols-1 gap-2 border-t border-[#DCE3EE] pt-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div className="flex items-center gap-2">
            <span className="shrink-0 rounded border border-[#DCE3EE] bg-[#F7F9FC] px-2 py-0.5 font-semibold text-[#0B1F3A]">
              Recorded
            </span>
            <span className="text-[#42546D]">Actual entries or CSV data</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="shrink-0 rounded border border-[#0F7A55]/30 bg-[#0F7A55]/10 px-2 py-0.5 font-semibold text-[#0F7A55]">
              Calculated
            </span>
            <span className="text-[#42546D]">Exact math from your records</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="shrink-0 rounded border border-[#0B1F3A]/25 bg-[#FFFFFF] px-2 py-0.5 font-semibold text-[#0B1F3A]">
              Forecast
            </span>
            <span className="text-[#42546D]">Model range (not guaranteed)</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="shrink-0 rounded border border-[#DCE3EE] bg-[#FFFFFF] px-2 py-0.5 font-semibold text-[#42546D]">
              Scenario
            </span>
            <span className="text-[#42546D]">Based on your assumptions</span>
          </div>
        </div>
      </section>

      {downloadError && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-[#B91C1C] bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{downloadError}</span>
        </div>
      )}

      {/* 2. Current Position Highlights (4-card clean grid) */}
      <section aria-label="Current financial highlights" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card-surface p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#42546D]">Monthly Surplus</p>
            <span className="rounded border border-[#0F7A55]/30 bg-[#0F7A55]/10 px-2 py-0.5 text-[10px] font-semibold text-[#0F7A55]">
              Calculated
            </span>
          </div>
          <p
            className={`mt-1.5 text-xl font-bold tabular-nums ${
              activeSummary.cashflow.available_balance < 0 ? 'text-[#B91C1C]' : 'text-[#0F7A55]'
            }`}
          >
            {formatInr(activeSummary.cashflow.available_balance)}
          </p>
          <p className="mt-1 text-xs text-[#42546D] tabular-nums">
            12-month pace: {formatInr(activeSummary.cashflow.available_balance * 12)}/yr
          </p>
        </div>

        <div className="card-surface p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#42546D]">Monthly Income vs. Spend</p>
            <span className="rounded border border-[#DCE3EE] bg-[#F7F9FC] px-2 py-0.5 text-[10px] font-semibold text-[#0B1F3A]">
              Recorded
            </span>
          </div>
          <p className="mt-1.5 text-xl font-bold tabular-nums text-[#0B1F3A]">
            {formatInr(activeSummary.cashflow.confirmed_income)}
          </p>
          <p className="mt-1 text-xs text-[#42546D] tabular-nums">
            Expenses: {formatInr(activeSummary.cashflow.recorded_expenses)}
          </p>
        </div>

        <div className="card-surface p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#42546D]">Active Debt &amp; EMIs</p>
            <span className="rounded border border-[#DCE3EE] bg-[#F7F9FC] px-2 py-0.5 text-[10px] font-semibold text-[#0B1F3A]">
              Recorded
            </span>
          </div>
          <p className="mt-1.5 text-xl font-bold tabular-nums text-[#0B1F3A]">{formatInr(totalDebtOutstanding)}</p>
          <p className="mt-1 text-xs text-[#42546D] tabular-nums">
            EMIs: {formatInr(activeSummary.cashflow.monthly_loan_emis)}/mo ({emiIncomeRatioPct}% of income)
          </p>
        </div>

        <div className="card-surface p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#42546D]">Goal Progress</p>
            <span className="rounded border border-[#0F7A55]/30 bg-[#0F7A55]/10 px-2 py-0.5 text-[10px] font-semibold text-[#0F7A55]">
              Calculated
            </span>
          </div>
          <p className="mt-1.5 text-xl font-bold tabular-nums text-[#0B1F3A]">
            {activeSummary.goals_overview.overall_progress_percent}%
          </p>
          <p className="mt-1 text-xs text-[#42546D] tabular-nums">
            {formatInr(activeSummary.goals_overview.total_saved)} of {formatInr(activeSummary.goals_overview.total_target)} across{' '}
            {isCsvActive ? activeSummary.goals_overview.total_goals : goals.length} goal(s)
          </p>
        </div>
      </section>

      {/* 3. Household Financial Health Overview (Stability Score + Resilience Indicators) */}
      {unifiedAnalysis && <StabilityCard assessment={unifiedAnalysis.stability_assessment} />}

      <section aria-label="Financial resilience indicators" className="card-surface space-y-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-[#0B1F3A]">Key Resilience Ratios (Calculated)</h3>
            <p className="text-xs text-[#42546D]">
              Measures your emergency cushion, debt load, and savings rate using recorded numbers only.
            </p>
          </div>
          <button
            type="button"
            aria-expanded={showAllFormulas}
            onClick={() => setShowAllFormulas((v) => !v)}
            className="inline-flex min-h-[36px] items-center gap-1 text-xs font-semibold text-[#0B1F3A] hover:text-[#0F7A55]"
          >
            <span>{showAllFormulas ? 'Hide formulas & caveats' : 'Show formulas & caveats'}</span>
            {showAllFormulas ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {activeSummary.resilience_indicators.map((ind) => (
            <div key={ind.name} className="card-subtle space-y-2 p-4">
              <div className="flex items-start justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wide text-[#42546D]">{ind.name}</h4>
                <span
                  className={`shrink-0 rounded-md border px-2 py-0.5 text-xs font-bold tabular-nums ${
                    ind.status === 'needs_attention'
                      ? 'border-[#B91C1C]/30 bg-[#FEF2F2] text-[#B91C1C]'
                      : ind.status === 'healthy'
                        ? 'border-[#0F7A55]/30 bg-[#0F7A55]/10 text-[#0F7A55]'
                        : 'border-[#DCE3EE] bg-[#FFFFFF] text-[#0B1F3A]'
                  }`}
                >
                  {ind.value_display}
                </span>
              </div>
              {showAllFormulas && (
                <div className="space-y-1 border-t border-[#DCE3EE] pt-2 text-[11px] text-[#42546D]">
                  <p>
                    <strong className="text-[#0B1F3A]">Formula:</strong> {ind.formula}
                  </p>
                  <p>
                    <strong className="text-[#0B1F3A]">Caveat:</strong> {ind.caveat}
                  </p>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* 4. Income & Expense Trends + Spending Category Analysis */}
      <section aria-label="Income, expenses, and category breakdown" className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Monthly Income, Expenses, Repayments & Surplus */}
        <div className="card-surface space-y-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#0B1F3A]">Income, Expenses &amp; Monthly Surplus</h3>
              <p className="text-xs text-[#42546D]">
                {isCsvActive
                  ? `Historical monthly records from ${displaySourceName}`
                  : 'Recorded monthly income vs. spending and EMI repayments'}
              </p>
            </div>

            <div role="group" aria-label="Trend view toggle" className="inline-flex rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] p-1">
              {(
                [
                  ['chart', 'Chart'],
                  ['table', 'Monthly Table'],
                ] as const
              ).map(([view, label]) => (
                <button
                  key={view}
                  type="button"
                  onClick={() => setTrendView(view)}
                  aria-pressed={trendView === view}
                  className={`min-h-[36px] rounded-md px-3 text-xs font-semibold transition ${
                    trendView === view ? 'bg-[#0B1F3A] text-[#FFFFFF]' : 'text-[#42546D] hover:text-[#0B1F3A]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {trendView === 'chart' ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={activeSummary.monthly_series} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#DCE3EE" vertical={false} />
                  <XAxis dataKey="month" stroke="#42546D" fontSize={11} tickLine={false} />
                  <YAxis stroke="#42546D" fontSize={11} tickLine={false} tickFormatter={(v) => formatInrCompact(Number(v))} />
                  <Tooltip formatter={(val: number) => formatInr(val)} />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="income" name="Income" fill="#0F7A55" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="expenses" name="Expenses" fill="#0B1F3A" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="repayments" name="Repayments (EMIs)" fill="#7C8FA6" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="max-h-72 overflow-auto">
              <table className="w-full text-left text-xs tabular-nums">
                <thead>
                  <tr className="border-b border-[#DCE3EE] text-[#42546D]">
                    <th className="py-2 pr-2 font-semibold">Month</th>
                    <th className="py-2 pr-2 text-right font-semibold">Income</th>
                    <th className="py-2 pr-2 text-right font-semibold">Expenses</th>
                    <th className="py-2 pr-2 text-right font-semibold">EMIs</th>
                    <th className="py-2 text-right font-semibold">Surplus</th>
                    {isCsvActive && <th className="py-2 pl-2 text-right font-semibold">Savings Bal.</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE3EE]/60">
                  {isCsvActive && unifiedAnalysis && unifiedAnalysis.monthly_trends.length > 0
                    ? unifiedAnalysis.monthly_trends.map((m, idx) => (
                        <tr key={String(m.month || idx)}>
                          <td className="py-2 pr-2 font-semibold text-[#0B1F3A]">{String(m.month)}</td>
                          <td className="py-2 pr-2 text-right text-[#0F7A55]">{formatInr(Number(m.income || 0))}</td>
                          <td className="py-2 pr-2 text-right text-[#0B1F3A]">{formatInr(Number(m.expenses || 0))}</td>
                          <td className="py-2 pr-2 text-right text-[#42546D]">{formatInr(Number(m.repayments || 0))}</td>
                          <td
                            className={`py-2 text-right font-semibold ${
                              Number(m.surplus || 0) < 0 ? 'text-[#B91C1C]' : 'text-[#0F7A55]'
                            }`}
                          >
                            {m.surplus !== null && m.surplus !== undefined ? formatInr(Number(m.surplus)) : 'Missing'}
                          </td>
                          <td className="py-2 pl-2 text-right text-[#0B1F3A]">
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
                            <td className="py-2 pr-2 font-semibold text-[#0B1F3A]">{m.month}</td>
                            <td className="py-2 pr-2 text-right text-[#0F7A55]">{formatInr(m.income)}</td>
                            <td className="py-2 pr-2 text-right text-[#0B1F3A]">{formatInr(m.expenses)}</td>
                            <td className="py-2 pr-2 text-right text-[#42546D]">{formatInr(m.repayments)}</td>
                            <td
                              className={`py-2 text-right font-semibold ${
                                rowSurplus < 0 ? 'text-[#B91C1C]' : 'text-[#0F7A55]'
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

        {/* Spending Category Analysis */}
        <div className="card-surface space-y-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[#0B1F3A]">Spending Category Analysis</h3>
              <p className="text-xs text-[#42546D]">Share of recorded household expenses by category</p>
            </div>
            <span className="rounded border border-[#DCE3EE] bg-[#F7F9FC] px-2 py-0.5 text-[11px] font-medium text-[#42546D]">
              Recorded
            </span>
          </div>

          {activeSummary.category_spending.length === 0 ? (
            <div className="flex h-64 items-center justify-center text-sm text-[#42546D]">
              No category expenses recorded yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 items-center gap-4 sm:grid-cols-2">
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={activeSummary.category_spending}
                      dataKey="amount"
                      nameKey="category"
                      innerRadius={52}
                      outerRadius={84}
                      paddingAngle={2}
                    >
                      {activeSummary.category_spending.map((entry, idx) => (
                        <Cell key={entry.category} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip formatter={(val: number) => formatInr(val)} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <ul className="space-y-2.5 text-xs">
                {activeSummary.category_spending.slice(0, 6).map((c, idx) => {
                  const pct = totalCategoryExpenses > 0 ? Math.round((c.amount / totalCategoryExpenses) * 100) : 0;
                  return (
                    <li key={c.category} className="flex items-center justify-between gap-2">
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                        />
                        <span className="truncate font-medium text-[#0B1F3A]">{c.category}</span>
                      </span>
                      <span className="shrink-0 font-semibold tabular-nums text-[#0B1F3A]">
                        {formatInr(c.amount)} <span className="text-[#42546D]">({pct}%)</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </section>

      {/* 5. EMI & Debt Patterns + Upcoming Financial Concerns */}
      <section aria-label="Debt patterns and upcoming concerns" className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Upcoming Financial Concerns */}
        <div className="card-surface space-y-4 p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0B1F3A] text-[#FFFFFF]">
                <CalendarClock className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#0B1F3A]">Upcoming Financial Concerns</h3>
                <p className="text-xs text-[#42546D]">Scheduled bills, tight budget warnings &amp; data notes</p>
              </div>
            </div>
            <span className="rounded border border-[#DCE3EE] bg-[#F7F9FC] px-2.5 py-0.5 text-xs font-semibold text-[#0B1F3A] tabular-nums">
              {concernsCount} item(s)
            </span>
          </div>

          {activeSummary.cashflow.available_balance < 0 && (
            <div className="flex items-start gap-2 rounded-lg border border-[#B91C1C]/40 bg-[#FEF2F2] p-3 text-xs text-[#B91C1C]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                <strong>Negative monthly surplus:</strong> Recorded expenses and commitments exceed confirmed income by{' '}
                {formatInr(Math.abs(activeSummary.cashflow.available_balance))}.
              </span>
            </div>
          )}

          {activeSummary.upcoming_commitments.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[#DCE3EE] bg-[#F7F9FC] p-4 text-xs text-[#42546D]">
              No individual upcoming bills or due dates flagged in this active view.
            </p>
          ) : (
            <ul className="divide-y divide-[#DCE3EE]">
              {activeSummary.upcoming_commitments.slice(0, 5).map((item) => {
                const isOverdue = item.status.toLowerCase() === 'overdue';
                return (
                  <li key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#0B1F3A]">{item.title}</p>
                      <p className="text-xs text-[#42546D]">
                        Due {formatDateShort(item.due_date)}
                        {item.is_autopay ? ' · Auto-pay on' : ' · Manual pay'}
                      </p>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className="text-sm font-bold text-[#0B1F3A]">{formatInr(item.amount)}</p>
                      <span
                        className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          isOverdue ? 'bg-[#FEF2F2] text-[#B91C1C]' : 'bg-[#F7F9FC] text-[#42546D]'
                        }`}
                      >
                        {isOverdue ? 'Overdue' : item.status}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {unifiedAnalysis && unifiedAnalysis.calculation_warnings.length > 0 && (
            <div className="rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] p-3 text-xs text-[#42546D] space-y-1">
              <p className="font-bold text-[#0B1F3A]">Data &amp; Quality Notes</p>
              {unifiedAnalysis.calculation_warnings.map((w, idx) => (
                <p key={idx}>• {w}</p>
              ))}
            </div>
          )}
        </div>

        {/* EMI & Debt Patterns */}
        <div className="card-surface space-y-4 p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#0F7A55]/10 text-[#0F7A55]">
                <Landmark className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#0B1F3A]">EMI &amp; Debt Patterns</h3>
                <p className="text-xs text-[#42546D]">Active loans, monthly EMI burden &amp; remaining balances</p>
              </div>
            </div>
            <span className="rounded border border-[#DCE3EE] bg-[#F7F9FC] px-2.5 py-0.5 text-xs font-semibold text-[#0B1F3A] tabular-nums">
              {emiIncomeRatioPct}% of income
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="card-subtle p-3">
              <p className="text-xs text-[#42546D]">Total Monthly EMIs</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-[#0B1F3A]">
                {formatInr(activeSummary.cashflow.monthly_loan_emis)}/mo
              </p>
            </div>
            <div className="card-subtle p-3">
              <p className="text-xs text-[#42546D]">Total Balance Left</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums text-[#0B1F3A]">
                {formatInr(totalDebtOutstanding)}
              </p>
            </div>
          </div>

          {!isCsvActive && activeLoans.length > 0 ? (
            <ul className="divide-y divide-[#DCE3EE]">
              {activeLoans.map((loan) => (
                <li key={loan.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#0B1F3A]">
                      {loan.lender_name} · {loan.loan_type}
                    </p>
                    <p className="text-[#42546D]">
                      {loan.annual_interest_rate}% interest · {loan.remaining_months} months left
                    </p>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <p className="text-sm font-bold text-[#0B1F3A]">{formatInr(loan.emi_amount)}/mo</p>
                    <p className="text-[#42546D]">Bal: {formatInr(loan.outstanding_principal)}</p>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-xl border border-dashed border-[#DCE3EE] bg-[#F7F9FC] p-4 text-xs text-[#42546D]">
              {isCsvActive
                ? 'Active CSV figures reflect aggregated monthly loan obligations from cleansed household-month records.'
                : 'No active loans recorded in the Manual Household Ledger.'}
            </p>
          )}
        </div>
      </section>

      {/* 6. 12-Month Statistical Forecast & Historical Comparison (Chronos-Bolt) */}
      {unifiedAnalysis && (
        <section id="chronos-forecast" aria-label="12-month financial forecast" className="card-surface space-y-5 p-5 sm:p-6">
          <div className="flex flex-col justify-between gap-4 border-b border-[#DCE3EE] pb-4 lg:flex-row lg:items-start">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0B1F3A] text-[#FFFFFF]">
                <TrendingUp className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-bold text-[#0B1F3A] sm:text-lg">
                    {forecastHorizon}-Month Financial Forecast (Chronos-Bolt)
                  </h3>
                  <span className="inline-flex items-center gap-1 rounded-md border border-[#0B1F3A]/25 bg-[#F7F9FC] px-2.5 py-0.5 text-[11px] font-semibold text-[#0B1F3A]">
                    <Sparkles className="h-3 w-3 text-[#0F7A55]" aria-hidden="true" />
                    Model Forecast — Not Guaranteed
                  </span>
                </div>
                <p className="text-xs text-[#42546D] sm:text-sm">
                  {unifiedAnalysis.forecast_readiness.reason} Compares your actual monthly history against statistical projections.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 lg:shrink-0">
              <div
                className="inline-flex rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] p-1"
                role="group"
                aria-label="Forecast horizon selector"
              >
                {HORIZON_OPTIONS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    disabled={!unifiedAnalysis.forecast_readiness.supported || forecastBusy}
                    onClick={() => setForecastHorizon(m)}
                    className={`min-h-[36px] rounded-md px-3 text-xs font-semibold transition ${
                      forecastHorizon === m ? 'bg-[#0B1F3A] text-[#FFFFFF]' : 'text-[#42546D] hover:text-[#0B1F3A]'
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
                className="btn-navy px-4 py-2 text-xs"
              >
                {forecastBusy ? 'Generating Forecast...' : 'Generate Forecast'}
              </button>
            </div>
          </div>

          {/* Plain-English Guide to Uncertainty Bands (p10, p50, p90) */}
          <div className="rounded-xl border border-[#DCE3EE] bg-[#F7F9FC] p-4 space-y-2">
            <p className="flex items-center gap-1.5 text-xs font-bold text-[#0B1F3A]">
              <HelpCircle className="h-4 w-4 text-[#0F7A55]" aria-hidden="true" />
              <span>How to Read Forecast Uncertainty (p10, p50, and p90) in Plain Language</span>
            </p>
            <div className="grid grid-cols-1 gap-2.5 text-xs text-[#42546D] md:grid-cols-3">
              <p>
                <strong className="text-[#0B1F3A]">Cautious Low End (p10):</strong> If months turn tighter than usual — roughly 9 out of 10 outcomes stay above this line.
              </p>
              <p>
                <strong className="text-[#0B1F3A]">Typical Middle Path (p50):</strong> The model&apos;s central expected path based on past monthly trends.
              </p>
              <p>
                <strong className="text-[#0B1F3A]">Favorable High End (p90):</strong> If months go better than usual — roughly 9 out of 10 outcomes stay below this line.
              </p>
            </div>
          </div>

          {!unifiedAnalysis.forecast_readiness.supported && unifiedAnalysis.forecast_readiness.limitations.length > 0 && (
            <div className="rounded-xl border border-[#DCE3EE] bg-[#FFFFFF] p-4 text-xs text-[#42546D] space-y-1">
              <p className="font-bold text-[#0B1F3A]">Why forecasting needs more history here:</p>
              {unifiedAnalysis.forecast_readiness.limitations.map((lim, idx) => (
                <p key={idx}>• {lim}</p>
              ))}
            </div>
          )}

          {forecastErr && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-[#B91C1C] bg-[#FEF2F2] p-3 text-xs text-[#B91C1C]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{forecastErr}</span>
            </div>
          )}

          {forecastData && forecastData.status === 'ok' && combinedForecastSeries.length > 0 && (
            <div className="space-y-4">
              {/* Historical vs Forecast Summary Cards */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {[
                  { title: 'Projected Income', block: forecastData.income_forecast, color: 'text-[#0F7A55]' },
                  { title: 'Projected Expenses', block: forecastData.expense_forecast, color: 'text-[#0B1F3A]' },
                  { title: 'Projected Net Cash Flow', block: forecastData.cashflow_forecast, color: 'text-[#0B1F3A]' },
                ].map(({ title, block, color }) => {
                  if (!block) return null;
                  const lastHist = block.historical[block.historical.length - 1];
                  const nextFc = block.forecast[0];
                  return (
                    <div key={title} className="card-subtle space-y-1.5 p-3.5">
                      <p className="text-xs font-bold text-[#0B1F3A]">{title}</p>
                      <p className={`text-lg font-bold tabular-nums ${color}`}>
                        {nextFc ? `${formatInr(nextFc.median)}/mo` : 'Unavailable'}{' '}
                        <span className="text-xs font-medium text-[#42546D]">(typical p50)</span>
                      </p>
                      {nextFc && (
                        <p className="text-xs text-[#42546D] tabular-nums">
                          Next month range (p10–p90): {formatInr(nextFc.lower_p10)} to {formatInr(nextFc.upper_p90)}
                        </p>
                      )}
                      {lastHist && (
                        <p className="text-xs text-[#42546D] tabular-nums">
                          Last recorded ({lastHist.month}): {formatInr(lastHist.value)}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#DCE3EE] bg-[#FFFFFF] px-4 py-2.5 text-xs text-[#42546D]">
                <span className="font-medium text-[#0B1F3A]">{forecastData.trend_summary}</span>
                <span>
                  Solid = Recorded History · Dashed = Forecast Middle (p50) · Shaded = p10–p90 Range
                </span>
              </div>

              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={combinedForecastSeries} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#DCE3EE" vertical={false} />
                    <XAxis dataKey="month" stroke="#42546D" fontSize={11} tickLine={false} />
                    <YAxis stroke="#42546D" fontSize={11} tickLine={false} tickFormatter={(v) => formatInrCompact(Number(v))} />
                    <Tooltip
                      formatter={(val: unknown) =>
                        Array.isArray(val)
                          ? `${formatInr(Number(val[0]))} – ${formatInr(Number(val[1]))}`
                          : formatInr(Number(val))
                      }
                      contentStyle={{ borderRadius: '0.75rem', borderColor: '#DCE3EE', fontSize: '12px' }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Area
                      type="monotone"
                      dataKey="cashflow_range"
                      name="Net Cash Flow Range (p10–p90)"
                      fill="#DCE3EE"
                      stroke="none"
                      fillOpacity={0.65}
                    />
                    <Line
                      type="monotone"
                      dataKey="historical_income"
                      name="Historical Income"
                      stroke="#0F7A55"
                      strokeWidth={2.2}
                      dot={{ r: 2.5 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="historical_expenses"
                      name="Historical Expenses"
                      stroke="#0B1F3A"
                      strokeWidth={2}
                      dot={{ r: 2.5 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="income_median"
                      name="Forecast Income (p50)"
                      stroke="#0F7A55"
                      strokeWidth={2.5}
                      strokeDasharray="5 4"
                    />
                    <Line
                      type="monotone"
                      dataKey="expenses_median"
                      name="Forecast Expenses (p50)"
                      stroke="#B91C1C"
                      strokeWidth={2}
                      strokeDasharray="5 4"
                    />
                    <Line
                      type="monotone"
                      dataKey="cashflow_median"
                      name="Forecast Cash Flow (p50)"
                      stroke="#42546D"
                      strokeWidth={2.2}
                      strokeDasharray="3 3"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>

              {/* Expandable Historical vs Forecast Month-by-Month Data Table */}
              <div>
                <button
                  type="button"
                  aria-expanded={showForecastTable}
                  onClick={() => setShowForecastTable((v) => !v)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-semibold text-[#0B1F3A] hover:text-[#0F7A55]"
                >
                  <span>
                    {showForecastTable
                      ? 'Hide historical vs. forecast month table'
                      : 'View historical vs. forecast month-by-month numbers'}
                  </span>
                  {showForecastTable ? (
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>

                {showForecastTable && (
                  <div className="mt-2 max-h-72 overflow-auto rounded-xl border border-[#DCE3EE]">
                    <table className="w-full min-w-[620px] text-left text-xs tabular-nums">
                      <thead className="bg-[#F7F9FC]">
                        <tr className="border-b border-[#DCE3EE] text-[#42546D]">
                          <th className="px-3 py-2 font-semibold">Month</th>
                          <th className="px-3 py-2 font-semibold">Data Type</th>
                          <th className="px-3 py-2 text-right font-semibold">Income</th>
                          <th className="px-3 py-2 text-right font-semibold">Expenses</th>
                          <th className="px-3 py-2 text-right font-semibold">Cash Flow (p10 – p90)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DCE3EE]/60">
                        {combinedForecastSeries.map((row) => (
                          <tr key={`${row.kind}-${row.month}`}>
                            <td className="px-3 py-2 font-semibold text-[#0B1F3A]">{row.month}</td>
                            <td className="px-3 py-2 text-[#42546D]">{row.kind}</td>
                            <td className="px-3 py-2 text-right text-[#0F7A55]">
                              {row.kind === 'Historical'
                                ? formatInr(row.historical_income || 0)
                                : formatInr(row.income_median || 0)}
                            </td>
                            <td className="px-3 py-2 text-right text-[#0B1F3A]">
                              {row.kind === 'Historical'
                                ? formatInr(row.historical_expenses || 0)
                                : formatInr(row.expenses_median || 0)}
                            </td>
                            <td className="px-3 py-2 text-right text-[#42546D]">
                              {row.kind === 'Historical'
                                ? formatInr((row.historical_income || 0) - (row.historical_expenses || 0))
                                : `${formatInr(row.cashflow_median || 0)} (${formatInr(row.cashflow_p10 || 0)} to ${formatInr(row.cashflow_p90 || 0)})`}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* 5-Year Assumption-Based Outlook */}
              {forecastData.five_year_projection && forecastData.five_year_projection.yearly_series.length > 0 && (
                <div className="rounded-xl border border-[#DCE3EE] bg-[#F7F9FC] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[#0B1F3A]">
                      5-Year Scenario Outlook (Illustrative Assumptions Only — Not Guaranteed)
                    </p>
                    <button
                      type="button"
                      aria-expanded={showFiveYearAssumptions}
                      onClick={() => setShowFiveYearAssumptions((v) => !v)}
                      className="text-xs font-semibold text-[#0B1F3A] underline hover:text-[#0F7A55]"
                    >
                      {showFiveYearAssumptions ? 'Hide assumptions' : 'See assumptions'}
                    </button>
                  </div>

                  {showFiveYearAssumptions && forecastData.five_year_projection.assumptions.length > 0 && (
                    <ul className="list-disc space-y-0.5 pl-4 text-xs text-[#42546D]">
                      {forecastData.five_year_projection.assumptions.map((a, idx) => (
                        <li key={idx}>{a}</li>
                      ))}
                    </ul>
                  )}

                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[460px] text-left text-xs tabular-nums">
                      <thead>
                        <tr className="border-b border-[#DCE3EE] text-[#42546D]">
                          <th className="py-1.5 pr-3 font-semibold">Year</th>
                          <th className="py-1.5 pr-3 text-right font-semibold">Total Put In</th>
                          <th className="py-1.5 pr-3 text-right font-semibold">Estimated Value</th>
                          <th className="py-1.5 text-right font-semibold">Today&apos;s Buying Power</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DCE3EE]">
                        {forecastData.five_year_projection.yearly_series.map((row) => (
                          <tr key={row.year}>
                            <td className="py-1.5 pr-3 font-semibold text-[#0B1F3A]">Year {row.year}</td>
                            <td className="py-1.5 pr-3 text-right text-[#42546D]">{formatInr(row.total_contributed)}</td>
                            <td className="py-1.5 pr-3 text-right font-semibold text-[#0F7A55]">
                              {formatInr(row.estimated_nominal_value)}
                            </td>
                            <td className="py-1.5 text-right text-[#0B1F3A]">
                              {formatInr(row.estimated_real_value)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <p className="text-xs text-[#42546D]">{forecastData.disclaimer}</p>
            </div>
          )}

          {forecastData && forecastData.status !== 'ok' && (
            <div className="rounded-xl border border-[#DCE3EE] bg-[#F7F9FC] p-3.5 text-xs text-[#0B1F3A]">
              <strong>{forecastData.status}:</strong> {forecastData.trend_summary}
            </div>
          )}
        </section>
      )}

      {/* 7. 1-Year & 10-Year Financial Scenarios (Editable Assumptions) */}
      <section aria-label="1-year and 10-year financial scenarios" className="card-surface space-y-5 p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-3 border-b border-[#DCE3EE] pb-4 sm:flex-row sm:items-center">
          <div>
            <h3 className="text-base font-bold text-[#0B1F3A] sm:text-lg">
              Savings Scenarios: 1-Year and 10-Year Outlook
            </h3>
            <p className="text-sm text-[#42546D]">
              Test how steady monthly saving, step-ups, and inflation could grow your household buffer under your chosen assumptions.
            </p>
          </div>
          <span className="shrink-0 rounded-md border border-[#DCE3EE] bg-[#F7F9FC] px-3 py-1 text-xs font-semibold text-[#0B1F3A]">
            Illustrative Scenario — Not Guaranteed
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
          <div>
            <label htmlFor="sc-initial" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
              Initial Savings (INR)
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
            <label htmlFor="sc-monthly" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
              Monthly Saving (INR)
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
            <label htmlFor="sc-stepup" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
              Yearly Increase (%)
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
            <label htmlFor="sc-return" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
              Assumed Return (% p.a.)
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
            <label htmlFor="sc-inflation" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
              Assumed Inflation (%)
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
              className="btn-primary w-full px-4 py-2.5 text-sm"
            >
              {scenarioBusy ? 'Updating...' : 'Update Scenarios'}
            </button>
          </div>
        </div>

        {scenarioErr && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-[#B91C1C] bg-[#FEF2F2] px-4 py-3 text-xs text-[#B91C1C]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{scenarioErr}</span>
          </div>
        )}

        {projection && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="card-subtle p-4">
                <p className="text-xs font-bold uppercase tracking-wide text-[#42546D]">1-Year Scenario (Estimated)</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-[#0F7A55]">
                  {formatInr(projection.one_year.estimated_nominal_value)}
                </p>
                <p className="mt-1 text-xs text-[#42546D] tabular-nums">
                  Money put in: {formatInr(projection.one_year.total_contributed)} · Today&apos;s buying power:{' '}
                  <strong className="text-[#0B1F3A]">{formatInr(projection.one_year.estimated_real_value)}</strong>
                </p>
              </div>

              <div className="card-subtle p-4">
                <p className="text-xs font-bold uppercase tracking-wide text-[#42546D]">10-Year Scenario (Estimated)</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-[#0B1F3A]">
                  {formatInr(projection.ten_year.estimated_nominal_value)}
                </p>
                <p className="mt-1 text-xs text-[#42546D] tabular-nums">
                  Money put in: {formatInr(projection.ten_year.total_contributed)} · Today&apos;s buying power:{' '}
                  <strong className="text-[#0B1F3A]">{formatInr(projection.ten_year.estimated_real_value)}</strong>
                </p>
              </div>
            </div>

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={projection.yearly_series} margin={{ top: 6, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#DCE3EE" vertical={false} />
                  <XAxis dataKey="year" tickFormatter={(y) => `Yr ${y}`} stroke="#42546D" fontSize={11} />
                  <YAxis stroke="#42546D" fontSize={11} tickFormatter={(v) => formatInrCompact(Number(v))} />
                  <Tooltip formatter={(val: number) => formatInr(val)} labelFormatter={(y) => `Year ${y}`} />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Line
                    type="monotone"
                    dataKey="estimated_nominal_value"
                    name="Estimated Value (Before Inflation)"
                    stroke="#0F7A55"
                    strokeWidth={2.5}
                  />
                  <Line
                    type="monotone"
                    dataKey="estimated_real_value"
                    name="Today's Buying Power (After Inflation)"
                    stroke="#0B1F3A"
                    strokeWidth={2}
                  />
                  <Line
                    type="monotone"
                    dataKey="total_contributed"
                    name="Total Money Put In"
                    stroke="#7C8FA6"
                    strokeDasharray="4 4"
                    strokeWidth={2}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>

            <div className="flex items-start gap-2 rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] p-3 text-xs text-[#42546D]">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0B1F3A]" aria-hidden="true" />
              <p>
                <strong className="text-[#0B1F3A]">Formula &amp; Assumptions:</strong>{' '}
                <code className="rounded bg-[#FFFFFF] px-1.5 py-0.5 text-[#0B1F3A]">{projection.formula}</code>.{' '}
                {projection.label}. Actual returns and inflation vary over time and are never guaranteed.
              </p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
