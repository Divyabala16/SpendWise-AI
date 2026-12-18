import React, { useEffect, useState } from 'react';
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
import { ChevronDown, ChevronUp, Download, Sparkles, TrendingUp } from 'lucide-react';
import { api } from '../lib/api';
import { formatInr, formatInrCompact } from '../lib/format';
import type { Goal, HouseholdSummary, Loan, ProjectionResponse, UnifiedAnalysisResponse } from '../types/finance';
import { HorizontalScrollStrip } from './HorizontalScrollStrip';
import { StabilityCard } from './StabilityCard';

interface InsightsTabProps {
  householdId: string;
  summary: HouseholdSummary | null;
  unifiedAnalysis: UnifiedAnalysisResponse | null;
  goals: Goal[];
  loans: Loan[];
  onRunForecast: (horizonMonths: number) => Promise<void>;
}

const CHART_COLORS = ['#4F46E5', '#059669', '#0F172A', '#0EA5E9', '#6366F1', '#64748B'];
const HORIZON_OPTIONS = [3, 6, 12, 24] as const;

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
  const [initialSavings, setInitialSavings] = useState('250000');
  const [monthlyContribution, setMonthlyContribution] = useState('20000');
  const [stepUpPct, setStepUpPct] = useState('5');
  const [returnPct, setReturnPct] = useState('7.5');
  const [inflationPct, setInflationPct] = useState('5.0');
  const [projection, setProjection] = useState<ProjectionResponse | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const runProjection = async () => {
    const res = await api.calculateProjections(householdId, {
      initial_savings: Number(initialSavings || 0),
      monthly_contribution: Number(monthlyContribution || 0),
      annual_contribution_step_up_pct: Number(stepUpPct || 0),
      assumed_annual_return_pct: Number(returnPct || 0),
      assumed_inflation_pct: Number(inflationPct || 0),
    });
    setProjection(res);
  };

  const activeSummary = unifiedAnalysis?.summary_compatible || summary;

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
      setForecastErr(err instanceof Error ? err.message : 'Unable to run Chronos-Bolt forecast.');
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

  if (!activeSummary) {
    return <div className="card-surface p-6 text-sm text-[#475569]">Loading overall household analysis...</div>;
  }

  const totalDebtOutstanding =
    unifiedAnalysis?.session.data_source === 'csv_upload'
      ? Number(unifiedAnalysis.loan_analysis.total_outstanding_principal || 0)
      : loans.filter((l) => l.status === 'active').reduce((acc, l) => acc + l.outstanding_principal, 0);

  const forecastData = unifiedAnalysis?.forecast;

  // Build unified Historical + Forecasted + Uncertainty Band series
  type CombinedForecastPoint = {
    month: string;
    historical_income?: number;
    historical_expenses?: number;
    income_median?: number;
    expenses_median?: number;
    cashflow_median?: number;
    cashflow_range?: [number, number];
  };

  const combinedForecastSeries: CombinedForecastPoint[] = [];
  if (forecastData?.status === 'ok') {
    const histInc = forecastData.income_forecast?.historical || [];
    const histExp = forecastData.expense_forecast?.historical || [];
    histInc.forEach((pt, idx) => {
      combinedForecastSeries.push({
        month: pt.month,
        historical_income: pt.value,
        historical_expenses: histExp[idx]?.value,
      });
    });

    forecastData.income_forecast?.forecast.forEach((pt, idx) => {
      const cf = forecastData.cashflow_forecast?.forecast[idx];
      combinedForecastSeries.push({
        month: pt.month,
        income_median: pt.median,
        expenses_median: forecastData.expense_forecast?.forecast[idx]?.median ?? 0,
        cashflow_median: cf?.median ?? 0,
        cashflow_range: cf ? [cf.lower_p10, cf.upper_p90] : undefined,
      });
    });
  }

  const isCsvActive = unifiedAnalysis?.session.data_source === 'csv_upload';

  return (
    <div className="space-y-6">
      {/* Header & Download Report */}
      <div className="hero-header-wash flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-lg font-bold text-[#0F172A] sm:text-xl">
            Financial Insights &amp; Forecasting — {unifiedAnalysis?.session.session_name || activeSummary.household_name}
          </h2>
          <p className="mt-1 text-xs text-[#475569]">
            {unifiedAnalysis?.value_provenance_note || activeSummary.value_labels_note}
          </p>
        </div>
        <button
          type="button"
          disabled={downloading}
          onClick={handleDownloadReport}
          className="btn-primary inline-flex shrink-0 items-center gap-2 px-4 py-2.5 text-sm"
        >
          <Download className="h-4 w-4" />
          {downloading ? 'Preparing Report...' : 'Download Household Report'}
        </button>
      </div>

      {downloadError && (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#DC2626]">
          {downloadError}
        </div>
      )}

      {/* Horizontal Key Highlights Strip */}
      <HorizontalScrollStrip ariaLabel="Insights key metrics" itemGapClass="gap-4">
        <div className="card-surface min-w-[230px] flex-1 snap-start space-y-1 p-4">
          <div className="flex justify-between text-xs">
            <span className="font-semibold text-[#64748B]">Annualized Run-Rate</span>
            <span className="rounded-full bg-[#EEF2FF] px-2 py-0.5 text-[10px] font-semibold text-[#4F46E5]">
              Calculated
            </span>
          </div>
          <p className="text-2xl font-bold tabular-nums text-[#059669]">
            {formatInr(activeSummary.cashflow.available_balance * 12)} / yr
          </p>
          <p className="text-xs text-[#475569]">
            12 × monthly surplus ({formatInr(activeSummary.cashflow.available_balance)})
          </p>
        </div>

        <div className="card-surface min-w-[230px] flex-1 snap-start space-y-1 p-4">
          <div className="flex justify-between text-xs">
            <span className="font-semibold text-[#64748B]">Active Debt Outstanding</span>
            <span className="rounded-full bg-[#F8FAFC] px-2 py-0.5 text-[10px] font-semibold text-[#475569] ring-1 ring-[#E2E8F0]">
              Recorded
            </span>
          </div>
          <p className="text-2xl font-bold tabular-nums text-[#0F172A]">{formatInr(totalDebtOutstanding)}</p>
          <p className="text-xs text-[#475569]">
            EMIs: {formatInr(activeSummary.cashflow.monthly_loan_emis)}/mo
            {!isCsvActive ? ` across ${loans.filter((l) => l.status === 'active').length} active loan(s)` : ''}
          </p>
        </div>

        <div className="card-surface min-w-[230px] flex-1 snap-start space-y-1 p-4">
          <div className="flex justify-between text-xs">
            <span className="font-semibold text-[#64748B]">Goal Progress Total</span>
            <span className="rounded-full bg-[#ECFDF5] px-2 py-0.5 text-[10px] font-semibold text-[#059669]">
              Calculated
            </span>
          </div>
          <p className="text-2xl font-bold tabular-nums text-[#4F46E5]">
            {activeSummary.goals_overview.overall_progress_percent}%
          </p>
          <p className="text-xs text-[#475569]">
            {formatInr(activeSummary.goals_overview.total_saved)} of {formatInr(activeSummary.goals_overview.total_target)} across{' '}
            {isCsvActive ? activeSummary.goals_overview.total_goals : goals.length} goal(s)
          </p>
        </div>
      </HorizontalScrollStrip>

      {/* Financial Stability Assessment */}
      {unifiedAnalysis && <StabilityCard assessment={unifiedAnalysis.stability_assessment} />}

      {/* Chronos-Bolt Statistical Forecast Section */}
      {unifiedAnalysis && (
        <section id="chronos-forecast" className="card-surface space-y-4 p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#4F46E5]">
                  <TrendingUp className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold text-[#0F172A]">Chronos-Bolt Financial Forecast</h3>
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#EEF2FF] px-2.5 py-0.5 text-[10px] font-semibold text-[#3730A3]">
                      <Sparkles className="h-3 w-3" />
                      Statistical Model
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-[#475569]">
                    {unifiedAnalysis.forecast_readiness.reason} Predicts up to 24 months with p10–p90 uncertainty bands (years 3–5 use transparent scenario assumptions).
                  </p>
                </div>
              </div>
            </div>

            {/* Horizon Period Selector Pills + Generate CTA */}
            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-1"
                role="group"
                aria-label="Forecast horizon selector"
              >
                {HORIZON_OPTIONS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    disabled={!unifiedAnalysis.forecast_readiness.supported || forecastBusy}
                    onClick={() => setForecastHorizon(m)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                      forecastHorizon === m ? 'bg-[#4F46E5] text-white shadow-sm' : 'text-[#475569] hover:text-[#0F172A]'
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
                className="btn-indigo px-4 py-2 text-xs"
              >
                {forecastBusy ? 'Running Chronos-Bolt...' : 'Generate Forecast'}
              </button>
            </div>
          </div>

          {forecastErr && (
            <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#DC2626]">
              {forecastErr}
            </div>
          )}

          {forecastData && forecastData.status === 'ok' && combinedForecastSeries.length > 0 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-2.5 text-xs text-[#0F172A]">
                <span>{forecastData.trend_summary}</span>
                <span className="font-semibold text-[#4F46E5]">
                  Model: {forecastData.model_id} · Solid = Historical · Dashed = Forecast (p50) · Shaded = p10–p90 Range
                </span>
              </div>

              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={combinedForecastSeries} margin={{ top: 10, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis dataKey="month" stroke="#64748B" fontSize={11} tickLine={false} />
                    <YAxis stroke="#64748B" fontSize={11} tickLine={false} tickFormatter={(v) => formatInrCompact(Number(v))} />
                    <Tooltip
                      formatter={(val: unknown) =>
                        Array.isArray(val)
                          ? `${formatInr(Number(val[0]))} – ${formatInr(Number(val[1]))}`
                          : formatInr(Number(val))
                      }
                      contentStyle={{ borderRadius: '0.75rem', borderColor: '#E2E8F0', fontSize: '12px' }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Area
                      type="monotone"
                      dataKey="cashflow_range"
                      name="Net Cash Flow Uncertainty (p10–p90)"
                      fill="#C7D2FE"
                      stroke="none"
                      fillOpacity={0.45}
                    />
                    <Line
                      type="monotone"
                      dataKey="historical_income"
                      name="Historical Income"
                      stroke="#059669"
                      strokeWidth={2.2}
                      dot={{ r: 2.5 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="historical_expenses"
                      name="Historical Expenses"
                      stroke="#0F172A"
                      strokeWidth={2}
                      dot={{ r: 2.5 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="income_median"
                      name="Forecast Income (p50)"
                      stroke="#059669"
                      strokeWidth={2.5}
                      strokeDasharray="5 4"
                    />
                    <Line
                      type="monotone"
                      dataKey="expenses_median"
                      name="Forecast Expenses (p50)"
                      stroke="#DC2626"
                      strokeWidth={2}
                      strokeDasharray="5 4"
                    />
                    <Line
                      type="monotone"
                      dataKey="cashflow_median"
                      name="Forecast Net Cash Flow (p50)"
                      stroke="#4F46E5"
                      strokeWidth={2.2}
                      strokeDasharray="3 3"
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>

              {forecastData.five_year_projection && forecastData.five_year_projection.yearly_series.length > 0 && (
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-2">
                  <p className="text-xs font-bold text-[#0F172A]">5-Year Scenario Outlook (Assumption-Based, Not Guaranteed)</p>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs tabular-nums">
                      <thead>
                        <tr className="border-b border-[#E2E8F0] text-[#64748B]">
                          <th className="py-1.5 pr-3">Year</th>
                          <th className="py-1.5 pr-3 text-right">Total Contributed</th>
                          <th className="py-1.5 pr-3 text-right">Nominal Estimate</th>
                          <th className="py-1.5 text-right">Inflation-Adjusted</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0]">
                        {forecastData.five_year_projection.yearly_series.map((row) => (
                          <tr key={row.year}>
                            <td className="py-1.5 pr-3 font-semibold text-[#0F172A]">Year {row.year}</td>
                            <td className="py-1.5 pr-3 text-right">{formatInr(row.total_contributed)}</td>
                            <td className="py-1.5 pr-3 text-right font-semibold text-[#059669]">
                              {formatInr(row.estimated_nominal_value)}
                            </td>
                            <td className="py-1.5 text-right text-[#475569]">
                              {formatInr(row.estimated_real_value)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <p className="text-[11px] text-[#64748B]">{forecastData.disclaimer}</p>
            </div>
          )}

          {forecastData && forecastData.status !== 'ok' && (
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 text-xs text-[#0F172A]">
              <strong>{forecastData.status}:</strong> {forecastData.trend_summary}
            </div>
          )}
        </section>
      )}

      {/* Resilience Indicators */}
      <section className="card-surface space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-bold text-[#0F172A]">Financial Resilience Indicators (Calculated)</h3>
          <button
            type="button"
            onClick={() => setShowAllFormulas((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#4F46E5] hover:underline"
          >
            {showAllFormulas ? 'Hide formulas & caveats' : 'Show formulas & caveats'}
            {showAllFormulas ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
        </div>

        <HorizontalScrollStrip ariaLabel="Financial resilience indicators" itemGapClass="gap-4">
          {activeSummary.resilience_indicators.map((ind) => (
            <div key={ind.name} className="card-subtle min-w-[260px] flex-1 snap-start space-y-1.5 p-4">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wide text-[#475569]">{ind.name}</h4>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ${
                    ind.status === 'needs_attention'
                      ? 'bg-[#FEF2F2] text-[#DC2626]'
                      : ind.status === 'healthy'
                        ? 'bg-[#ECFDF5] text-[#059669]'
                        : 'bg-[#FFFFFF] text-[#0F172A] ring-1 ring-[#E2E8F0]'
                  }`}
                >
                  {ind.value_display}
                </span>
              </div>
              {showAllFormulas && (
                <div className="space-y-1 border-t border-[#E2E8F0] pt-2 text-[11px] text-[#475569]">
                  <p>
                    <strong className="text-[#0F172A]">Formula:</strong> {ind.formula}
                  </p>
                  <p>
                    <strong className="text-[#0F172A]">Caveat:</strong> {ind.caveat}
                  </p>
                </div>
              )}
            </div>
          ))}
        </HorizontalScrollStrip>
      </section>

      {/* Cash Flow & Category Charts */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="card-surface p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-base font-bold text-[#0F172A]">Income vs. Expenses &amp; Repayments</h3>
            <span className="text-xs text-[#64748B]">Calculated</span>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={activeSummary.monthly_series} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="month" stroke="#64748B" fontSize={11} tickLine={false} />
                <YAxis stroke="#64748B" fontSize={11} tickLine={false} tickFormatter={(v) => formatInrCompact(Number(v))} />
                <Tooltip formatter={(val: number) => formatInr(val)} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="income" name="Income" fill="#059669" radius={[5, 5, 0, 0]} />
                <Bar dataKey="expenses" name="Expenses" fill="#4F46E5" radius={[5, 5, 0, 0]} />
                <Bar dataKey="repayments" name="Repayments (EMIs)" fill="#94A3B8" radius={[5, 5, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card-surface p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-base font-bold text-[#0F172A]">Spending by Category</h3>
            <span className="text-xs text-[#64748B]">Shared expenses</span>
          </div>
          {activeSummary.category_spending.length === 0 ? (
            <div className="flex h-64 items-center justify-center text-sm text-[#64748B]">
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
                      outerRadius={86}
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
              <ul className="space-y-2 text-xs">
                {activeSummary.category_spending.slice(0, 6).map((c, idx) => (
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
      </div>

      {/* Approved CSV Full Monthly Breakdown Table (moved cleanly from Home to Insights) */}
      {isCsvActive && unifiedAnalysis && unifiedAnalysis.monthly_trends.length > 0 && (
        <section className="card-surface space-y-3 p-5">
          <div>
            <h3 className="text-base font-bold text-[#0F172A]">Approved CSV Monthly Breakdown</h3>
            <p className="text-xs text-[#475569]">
              Complete chronological summary from cleansed shared records ({unifiedAnalysis.session.session_name})
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-[#64748B]">
                  <th className="py-2 pr-3">Month</th>
                  <th className="py-2 pr-3 text-right">Income</th>
                  <th className="py-2 pr-3 text-right">Expenses</th>
                  <th className="py-2 pr-3 text-right">Repayments (EMI)</th>
                  <th className="py-2 pr-3 text-right">Surplus</th>
                  <th className="py-2 text-right">Savings Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E8F0]">
                {unifiedAnalysis.monthly_trends.map((m, idx) => (
                  <tr key={String(m.month || idx)}>
                    <td className="py-2 pr-3 font-semibold text-[#0F172A]">{String(m.month)}</td>
                    <td className="py-2 pr-3 text-right text-[#059669]">{formatInr(Number(m.income || 0))}</td>
                    <td className="py-2 pr-3 text-right text-[#0F172A]">{formatInr(Number(m.expenses || 0))}</td>
                    <td className="py-2 pr-3 text-right text-[#475569]">{formatInr(Number(m.repayments || 0))}</td>
                    <td
                      className={`py-2 pr-3 text-right font-semibold ${
                        Number(m.surplus || 0) < 0 ? 'text-[#DC2626]' : 'text-[#059669]'
                      }`}
                    >
                      {m.surplus !== null && m.surplus !== undefined ? formatInr(Number(m.surplus)) : 'Missing'}
                    </td>
                    <td className="py-2 text-right text-[#0F172A]">
                      {m.savings_balance !== null && m.savings_balance !== undefined
                        ? formatInr(Number(m.savings_balance))
                        : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 1-Year & 10-Year Scenarios with Editable Assumptions & Line Chart */}
      <section className="card-surface space-y-5 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-[#0F172A]">
              Savings &amp; Goal Progress: 1-Year and 10-Year Scenarios
            </h3>
            <p className="text-xs text-[#475569]">
              All projection outputs are <strong>Estimated</strong> under your editable assumptions—never guarantees.
            </p>
          </div>
          <span className="rounded-full bg-[#F8FAFC] px-3 py-1 text-xs font-semibold text-[#475569] ring-1 ring-[#E2E8F0]">
            Assumption-Based
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0F172A]">Initial Savings (INR)</label>
            <input
              type="number"
              min="0"
              className="input-field"
              value={initialSavings}
              onChange={(e) => setInitialSavings(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0F172A]">Monthly Saving (INR)</label>
            <input
              type="number"
              min="0"
              className="input-field"
              value={monthlyContribution}
              onChange={(e) => setMonthlyContribution(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0F172A]">Annual Step-up (%)</label>
            <input
              type="number"
              min="0"
              max="50"
              className="input-field"
              value={stepUpPct}
              onChange={(e) => setStepUpPct(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0F172A]">Assumed Return (%)</label>
            <input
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
            <label className="mb-1 block text-xs font-medium text-[#0F172A]">Assumed Inflation (%)</label>
            <input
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
            <button type="button" onClick={runProjection} className="btn-primary w-full py-2 text-xs">
              Update Scenarios
            </button>
          </div>
        </div>

        {projection && (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="card-subtle p-4">
                <p className="text-xs font-semibold text-[#64748B]">1-Year Scenario (Estimated)</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-[#059669]">
                  {formatInr(projection.one_year.estimated_nominal_value)}
                </p>
                <p className="text-xs text-[#475569]">
                  Principal contributed: {formatInr(projection.one_year.total_contributed)} · Real (inflation-adjusted):{' '}
                  {formatInr(projection.one_year.estimated_real_value)}
                </p>
              </div>
              <div className="card-subtle p-4">
                <p className="text-xs font-semibold text-[#64748B]">10-Year Scenario (Estimated)</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-[#4F46E5]">
                  {formatInr(projection.ten_year.estimated_nominal_value)}
                </p>
                <p className="text-xs text-[#475569]">
                  Principal contributed: {formatInr(projection.ten_year.total_contributed)} · Real (inflation-adjusted):{' '}
                  {formatInr(projection.ten_year.estimated_real_value)}
                </p>
              </div>
            </div>

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={projection.yearly_series} margin={{ top: 6, right: 10, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                  <XAxis dataKey="year" tickFormatter={(y) => `Yr ${y}`} stroke="#64748B" fontSize={11} />
                  <YAxis stroke="#64748B" fontSize={11} tickFormatter={(v) => formatInrCompact(Number(v))} />
                  <Tooltip formatter={(val: number) => formatInr(val)} labelFormatter={(y) => `Year ${y}`} />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Line
                    type="monotone"
                    dataKey="estimated_nominal_value"
                    name="Estimated Nominal Value"
                    stroke="#4F46E5"
                    strokeWidth={2.5}
                  />
                  <Line
                    type="monotone"
                    dataKey="estimated_real_value"
                    name="Estimated Inflation-Adjusted"
                    stroke="#059669"
                    strokeWidth={2}
                  />
                  <Line
                    type="monotone"
                    dataKey="total_contributed"
                    name="Total Contributed"
                    stroke="#94A3B8"
                    strokeDasharray="4 4"
                    strokeWidth={2}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </section>
    </div>
  );
};
