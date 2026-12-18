import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, TrendingUp } from 'lucide-react';
import { api } from '../lib/api';
import { formatInr } from '../lib/format';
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

const CHART_COLORS = ['#0F7A55', '#0B1F3A', '#3B6E8C', '#5C7B6F', '#7C8FA6', '#9BB0C9'];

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
  }, [activeSummary?.household_id, unifiedAnalysis?.session.session_id]);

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
    return <div className="card-surface p-6 text-sm text-[#0B1F3A]">Loading overall household analysis...</div>;
  }

  const totalDebtOutstanding =
    unifiedAnalysis?.session.data_source === 'csv_upload'
      ? Number(unifiedAnalysis.loan_analysis.total_outstanding_principal || 0)
      : loans.filter((l) => l.status === 'active').reduce((acc, l) => acc + l.outstanding_principal, 0);

  const forecastData = unifiedAnalysis?.forecast;
  const forecastChartSeries =
    forecastData?.income_forecast?.forecast.map((pt, idx) => ({
      month: pt.month,
      income_median: pt.median,
      expenses_median: forecastData.expense_forecast?.forecast[idx]?.median ?? 0,
      cashflow_median: forecastData.cashflow_forecast?.forecast[idx]?.median ?? 0,
      cashflow_p10: forecastData.cashflow_forecast?.forecast[idx]?.lower_p10 ?? 0,
      cashflow_p90: forecastData.cashflow_forecast?.forecast[idx]?.upper_p90 ?? 0,
    })) || [];

  return (
    <div className="space-y-6">
      {/* Overall Analysis Header & Download Report */}
      <div className="card-surface flex flex-col justify-between gap-4 p-5 md:flex-row md:items-center">
        <div>
          <h2 className="text-lg font-bold text-[#0B1F3A]">
            Overall Analysis — {unifiedAnalysis?.session.session_name || activeSummary.household_name}
          </h2>
          <p className="mt-1 text-xs text-[#0B1F3A]/75">
            {unifiedAnalysis?.value_provenance_note || activeSummary.value_labels_note}
          </p>
        </div>
        <button
          type="button"
          disabled={downloading}
          onClick={handleDownloadReport}
          className="btn-primary inline-flex items-center gap-2 px-4 py-2.5 text-sm"
        >
          <Download className="h-4 w-4" />
          {downloading ? 'Preparing Report...' : 'Download Household Report'}
        </button>
      </div>

      {unifiedAnalysis && <StabilityCard assessment={unifiedAnalysis.stability_assessment} />}

      {/* Chronos-Bolt Statistical Forecast Section */}
      {unifiedAnalysis && (
        <div className="card-surface p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <TrendingUp className="h-5 w-5 text-[#0F7A55]" />
                <h3 className="text-base font-bold text-[#0B1F3A]">Chronos-Bolt Financial Forecast (Statistical)</h3>
              </div>
              <p className="mt-0.5 text-xs text-[#0B1F3A]/75">
                {unifiedAnalysis.forecast_readiness.reason} Statistically predicts up to 24 months (years 3–5 use assumption scenarios).
              </p>
            </div>
            <div className="flex items-center gap-2">
              <select
                className="input-field w-32 py-1.5 text-xs"
                value={forecastHorizon}
                onChange={(e) => setForecastHorizon(Number(e.target.value))}
                disabled={!unifiedAnalysis.forecast_readiness.supported || forecastBusy}
              >
                <option value={3}>3 Months</option>
                <option value={6}>6 Months</option>
                <option value={12}>12 Months</option>
                <option value={24}>24 Months</option>
              </select>
              <button
                type="button"
                disabled={!unifiedAnalysis.forecast_readiness.supported || forecastBusy}
                onClick={handleRunForecast}
                className="btn-primary px-4 py-1.5 text-xs"
              >
                {forecastBusy ? 'Running Chronos-Bolt...' : 'Generate Forecast'}
              </button>
            </div>
          </div>

          {forecastErr && (
            <div className="rounded border border-[#B91C1C] p-3 text-xs text-[#B91C1C]">{forecastErr}</div>
          )}

          {forecastData && forecastData.status === 'ok' && forecastChartSeries.length > 0 && (
            <div className="space-y-3">
              <p className="text-xs font-medium text-[#0B1F3A]">{forecastData.trend_summary}</p>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={forecastChartSeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#DCE3EE" />
                    <XAxis dataKey="month" stroke="#0B1F3A" fontSize={12} />
                    <YAxis stroke="#0B1F3A" fontSize={12} />
                    <Tooltip formatter={(val: number) => formatInr(val)} />
                    <Line type="monotone" dataKey="income_median" name="Forecast Income (p50)" stroke="#0F7A55" strokeWidth={2.5} />
                    <Line type="monotone" dataKey="expenses_median" name="Forecast Expenses (p50)" stroke="#0B1F3A" strokeWidth={2} />
                    <Line type="monotone" dataKey="cashflow_median" name="Net Cash Flow (p50)" stroke="#3B6E8C" strokeWidth={2} strokeDasharray="4 4" />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <p className="text-[11px] text-[#0B1F3A]/65">{forecastData.disclaimer}</p>
            </div>
          )}

          {forecastData && forecastData.status !== 'ok' && (
            <div className="rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] p-3 text-xs text-[#0B1F3A]">
              <strong>{forecastData.status}:</strong> {forecastData.trend_summary}
            </div>
          )}
        </div>
      )}

      {downloadError && (
        <div className="rounded-lg border border-[#B91C1C] bg-[#FFFFFF] px-4 py-3 text-sm text-[#B91C1C]">
          {downloadError}
        </div>
      )}

      {/* Savings, Debt & Resilience Indicators */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="card-surface p-4 space-y-1">
          <div className="flex justify-between text-xs">
            <span className="font-semibold text-[#0B1F3A]/60">Annualized Run-Rate</span>
            <span className="rounded border border-[#DCE3EE] px-1.5 py-0.5 text-[10px]">Calculated</span>
          </div>
          <p className="text-xl font-bold text-[#0F7A55]">
            {formatInr(activeSummary.cashflow.available_balance * 12)} / yr
          </p>
          <p className="text-xs text-[#0B1F3A]/70">
            Estimated yearly net surplus (12 × current monthly surplus of {formatInr(activeSummary.cashflow.available_balance)}).
          </p>
        </div>

        <div className="card-surface p-4 space-y-1">
          <div className="flex justify-between text-xs">
            <span className="font-semibold text-[#0B1F3A]/60">Active Debt Outstanding</span>
            <span className="rounded border border-[#DCE3EE] px-1.5 py-0.5 text-[10px]">User-provided</span>
          </div>
          <p className="text-xl font-bold text-[#0B1F3A]">{formatInr(totalDebtOutstanding)}</p>
          <p className="text-xs text-[#0B1F3A]/70">
            Monthly EMIs: {formatInr(activeSummary.cashflow.monthly_loan_emis)}
            {unifiedAnalysis?.session.data_source !== 'csv_upload'
              ? ` across ${loans.filter((l) => l.status === 'active').length} active loan(s).`
              : ' (approved CSV portfolio).'}
          </p>
        </div>

        <div className="card-surface p-4 space-y-1">
          <div className="flex justify-between text-xs">
            <span className="font-semibold text-[#0B1F3A]/60">Goal Progress Total</span>
            <span className="rounded border border-[#DCE3EE] px-1.5 py-0.5 text-[10px]">Calculated</span>
          </div>
          <p className="text-xl font-bold text-[#0F7A55]">{activeSummary.goals_overview.overall_progress_percent}%</p>
          <p className="text-xs text-[#0B1F3A]/70">
            {formatInr(activeSummary.goals_overview.total_saved)} saved toward {formatInr(activeSummary.goals_overview.total_target)} across{' '}
            {unifiedAnalysis?.session.data_source === 'csv_upload'
              ? activeSummary.goals_overview.total_goals
              : goals.length}{' '}
            goal(s).
          </p>
        </div>
      </div>

      {/* Resilience Indicators with Formulas & Caveats */}
      <div className="card-surface p-5">
        <h3 className="mb-3 text-base font-bold text-[#0B1F3A]">Financial Resilience Indicators (Calculated)</h3>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {activeSummary.resilience_indicators.map((ind) => (
            <div key={ind.name} className="rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wide text-[#0B1F3A]">{ind.name}</h4>
                <span
                  className={`text-xs font-bold ${
                    ind.status === 'needs_attention'
                      ? 'text-[#B91C1C]'
                      : ind.status === 'healthy'
                        ? 'text-[#0F7A55]'
                        : 'text-[#0B1F3A]'
                  }`}
                >
                  {ind.value_display}
                </span>
              </div>
              <p className="text-[11px] text-[#0B1F3A]/75">
                <strong>Formula:</strong> {ind.formula}
              </p>
              <p className="text-[11px] text-[#0B1F3A]/65">
                <strong>Caveat:</strong> {ind.caveat}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Required Charts: Bar (Income vs Expenses & Repayments) + Donut (Spending by Category) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="card-surface p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-base font-semibold text-[#0B1F3A]">Income vs. Expenses & Repayments</h3>
            <span className="text-xs text-[#0B1F3A]/60">Calculated</span>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={activeSummary.monthly_series}>
                <CartesianGrid strokeDasharray="3 3" stroke="#DCE3EE" />
                <XAxis dataKey="month" stroke="#0B1F3A" fontSize={12} />
                <YAxis stroke="#0B1F3A" fontSize={12} />
                <Tooltip formatter={(val: number) => formatInr(val)} />
                <Bar dataKey="income" name="Income" fill="#0F7A55" radius={[4, 4, 0, 0]} />
                <Bar dataKey="expenses" name="Expenses" fill="#0B1F3A" radius={[4, 4, 0, 0]} />
                <Bar dataKey="repayments" name="Repayments (EMIs)" fill="#7C8FA6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card-surface p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-base font-semibold text-[#0B1F3A]">Spending by Category (Donut)</h3>
            <span className="text-xs text-[#0B1F3A]/60">User-provided</span>
          </div>
          {activeSummary.category_spending.length === 0 ? (
            <div className="flex h-64 items-center justify-center text-sm text-[#0B1F3A]/60">
              No category expenses recorded yet.
            </div>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={activeSummary.category_spending}
                    dataKey="amount"
                    nameKey="category"
                    innerRadius={55}
                    outerRadius={90}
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
          )}
        </div>
      </div>

      {/* 1-Year & 10-Year Scenarios with Editable Assumptions & Line Chart */}
      <div className="card-surface p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-[#0B1F3A]">
              Savings & Goal Progress: 1-Year and 10-Year Scenarios
            </h3>
            <p className="text-xs text-[#0B1F3A]/70">
              All projection outputs are <strong>Estimated</strong> under your editable assumptions—never forecasts or guarantees.
            </p>
          </div>
          <span className="rounded border border-[#DCE3EE] bg-[#F7F9FC] px-2.5 py-0.5 text-xs font-semibold text-[#0B1F3A]">
            Estimated
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0B1F3A]">Initial Savings (INR)</label>
            <input
              type="number"
              min="0"
              className="input-field"
              value={initialSavings}
              onChange={(e) => setInitialSavings(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0B1F3A]">Monthly Saving (INR)</label>
            <input
              type="number"
              min="0"
              className="input-field"
              value={monthlyContribution}
              onChange={(e) => setMonthlyContribution(e.target.value)}
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0B1F3A]">Annual Step-up (%)</label>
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
            <label className="mb-1 block text-xs font-medium text-[#0B1F3A]">Assumed Return (%)</label>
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
            <label className="mb-1 block text-xs font-medium text-[#0B1F3A]">Assumed Inflation (%)</label>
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
              <div className="rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] p-4">
                <p className="text-xs font-semibold text-[#0B1F3A]/65">1-Year Scenario (Estimated)</p>
                <p className="mt-1 text-xl font-bold text-[#0F7A55]">
                  {formatInr(projection.one_year.estimated_nominal_value)}
                </p>
                <p className="text-xs text-[#0B1F3A]/75">
                  Principal contributed: {formatInr(projection.one_year.total_contributed)} · Real (inflation-adjusted):{' '}
                  {formatInr(projection.one_year.estimated_real_value)}
                </p>
              </div>
              <div className="rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] p-4">
                <p className="text-xs font-semibold text-[#0B1F3A]/65">10-Year Scenario (Estimated)</p>
                <p className="mt-1 text-xl font-bold text-[#0F7A55]">
                  {formatInr(projection.ten_year.estimated_nominal_value)}
                </p>
                <p className="text-xs text-[#0B1F3A]/75">
                  Principal contributed: {formatInr(projection.ten_year.total_contributed)} · Real (inflation-adjusted):{' '}
                  {formatInr(projection.ten_year.estimated_real_value)}
                </p>
              </div>
            </div>

            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={projection.yearly_series}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#DCE3EE" />
                  <XAxis dataKey="year" tickFormatter={(y) => `Yr ${y}`} stroke="#0B1F3A" fontSize={12} />
                  <YAxis stroke="#0B1F3A" fontSize={12} />
                  <Tooltip formatter={(val: number) => formatInr(val)} labelFormatter={(y) => `Year ${y}`} />
                  <Line
                    type="monotone"
                    dataKey="estimated_nominal_value"
                    name="Estimated Nominal Value"
                    stroke="#0F7A55"
                    strokeWidth={2.5}
                  />
                  <Line
                    type="monotone"
                    dataKey="estimated_real_value"
                    name="Estimated Inflation-Adjusted"
                    stroke="#0B1F3A"
                    strokeWidth={2}
                  />
                  <Line
                    type="monotone"
                    dataKey="total_contributed"
                    name="Total Contributed"
                    stroke="#7C8FA6"
                    strokeDasharray="4 4"
                    strokeWidth={2}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
