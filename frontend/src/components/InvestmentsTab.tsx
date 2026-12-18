import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  AreaChart as AreaChartIcon,
  BookOpen,
  Calculator,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Info,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import { formatInr, formatInrCompact } from '../lib/format';
import type { InvestmentComparisonItem, InvestmentsResponse, ProjectionResponse } from '../types/finance';

interface InvestmentsTabProps {
  householdId: string;
}

const INVESTMENT_GLOSSARY: Array<{ term: string; explanation: string }> = [
  {
    term: 'Compounding',
    explanation: 'Earning returns not only on the money you deposit, but also on the earlier returns that stay invested over time.',
  },
  {
    term: 'Nominal vs. Today’s Buying Power (Real Value)',
    explanation: 'Nominal is the rupee number you see later; real value adjusts for inflation so you know roughly what it could buy in today’s prices.',
  },
  {
    term: 'Liquidity & Lock-in Period',
    explanation: 'Liquidity means how easily you can turn an investment back into cash. Lock-in is a period where withdrawals are restricted or penalized.',
  },
  {
    term: 'DICGC ₹5 Lakh Deposit Cover',
    explanation: 'Bank deposits (savings, FD, RD) in insured Indian banks are covered up to ₹5 lakh per depositor per bank (principal + interest) under DICGC rules.',
  },
  {
    term: 'Expense Ratio (TER) & Exit Load',
    explanation: 'Annual management charge inside mutual funds (TER) and any small fee charged if you withdraw before a specified short period (exit load).',
  },
  {
    term: 'Bond Interest-Rate Risk',
    explanation: 'If market interest rates rise after you buy a bond, its resale price before maturity usually drops; holding until maturity avoids price swings unless the issuer defaults.',
  },
];

export const InvestmentsTab: React.FC<InvestmentsTabProps> = ({ householdId }) => {
  const [goalHorizon, setGoalHorizon] = useState('all');
  const [riskTolerance, setRiskTolerance] = useState('all');
  const [liquidityNeed, setLiquidityNeed] = useState('all');
  const [data, setData] = useState<InvestmentsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAlternatives, setShowAlternatives] = useState(true);
  const [showGlossary, setShowGlossary] = useState(false);
  const [showYearlyTable, setShowYearlyTable] = useState(false);

  // Illustrative compounding & duration comparison (backend projection engine)
  const [initialAmt, setInitialAmt] = useState('50000');
  const [monthlyAmt, setMonthlyAmt] = useState('5000');
  const [assumedReturn, setAssumedReturn] = useState('7.0');
  const [assumedInflation, setAssumedInflation] = useState('5.0');
  const [calcResult, setCalcResult] = useState<ProjectionResponse | null>(null);
  const [calcBusy, setCalcBusy] = useState(false);

  const loadComparisons = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getInvestments({
        goal_horizon: goalHorizon,
        risk_tolerance: riskTolerance,
        liquidity_need: liquidityNeed,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load educational categories.');
    } finally {
      setLoading(false);
    }
  };

  const runIllustrativeCalc = async () => {
    const init = Number(initialAmt || 0);
    const monthly = Number(monthlyAmt || 0);
    const ret = Number(assumedReturn || 0);
    const inf = Number(assumedInflation || 0);
    if (
      !Number.isFinite(init) ||
      init < 0 ||
      !Number.isFinite(monthly) ||
      monthly < 0 ||
      !Number.isFinite(ret) ||
      ret < 0 ||
      ret > 30 ||
      !Number.isFinite(inf) ||
      inf < 0 ||
      inf > 25
    ) {
      setError('Enter valid non-negative amounts, return rate (0–30%), and inflation rate (0–25%).');
      return;
    }
    setError(null);
    setCalcBusy(true);
    try {
      const res = await api.calculateProjections(householdId, {
        initial_savings: init,
        monthly_contribution: monthly,
        annual_contribution_step_up_pct: 0,
        assumed_annual_return_pct: ret,
        assumed_inflation_pct: inf,
      });
      setCalcResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to compute illustrative compounding estimate.');
    } finally {
      setCalcBusy(false);
    }
  };

  useEffect(() => {
    loadComparisons();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goalHorizon, riskTolerance, liquidityNeed]);

  useEffect(() => {
    runIllustrativeCalc();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [householdId]);

  const hasFilters = goalHorizon !== 'all' || riskTolerance !== 'all' || liquidityNeed !== 'all';

  const resetFilters = () => {
    setGoalHorizon('all');
    setRiskTolerance('all');
    setLiquidityNeed('all');
  };

  const fiveYearRow = calcResult?.yearly_series.find((y) => y.year === 5) || null;
  const chartData =
    calcResult?.yearly_series.map((y) => ({
      yearLabel: `Yr ${y.year}`,
      contributed: Math.round(y.total_contributed),
      nominal: Math.round(y.estimated_nominal_value),
      real: Math.round(y.estimated_real_value),
    })) || [];

  const renderCategoryCard = (item: InvestmentComparisonItem, isMatched: boolean) => (
    <article
      key={item.id}
      className={`card-surface flex flex-col justify-between space-y-4 p-5 sm:p-6 ${
        isMatched ? 'border-[#0F7A55]/40' : 'border-[#DCE3EE]'
      }`}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h4 className="text-base font-bold text-[#0B1F3A]">{item.category}</h4>
            <p className="mt-1 text-xs font-medium text-[#42546D]">{item.match_explanation}</p>
          </div>
          <span
            className={`shrink-0 rounded-md border px-2.5 py-1 text-[11px] font-semibold ${
              isMatched
                ? 'border-[#0F7A55]/30 bg-[#0F7A55]/10 text-[#0F7A55]'
                : 'border-[#DCE3EE] bg-[#F7F9FC] text-[#42546D]'
            }`}
          >
            {isMatched ? 'Matches Your Need' : 'Alternative Option'}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <div className="card-subtle p-3">
            <p className="text-xs font-bold uppercase tracking-wide text-[#0B1F3A]">What it suits &amp; duration</p>
            <p className="mt-1 text-xs text-[#42546D]">{item.typical_goals}</p>
            <p className="mt-1 text-xs font-medium text-[#0B1F3A]">Typical horizon: {item.time_horizon}</p>
          </div>

          <div className="card-subtle p-3">
            <p className="text-xs font-bold uppercase tracking-wide text-[#0B1F3A]">Risk &amp; potential loss</p>
            <p className="mt-1 text-xs text-[#42546D]">{item.risk_level}</p>
          </div>

          <div className="card-subtle p-3">
            <p className="text-xs font-bold uppercase tracking-wide text-[#0B1F3A]">Lock-in &amp; cash access</p>
            <p className="mt-1 text-xs text-[#42546D]">{item.liquidity}</p>
          </div>

          <div className="card-subtle p-3">
            <p className="text-xs font-bold uppercase tracking-wide text-[#0B1F3A]">Costs, fees &amp; tax rules</p>
            <p className="mt-1 text-xs text-[#42546D]">{item.costs}</p>
          </div>
        </div>

        <div className="rounded-lg border border-[#DCE3EE] bg-[#FFFFFF] p-3 text-xs text-[#42546D]">
          <p className="font-bold text-[#0B1F3A]">Advantages, disadvantages &amp; precautions</p>
          <p className="mt-1">{item.trade_offs}</p>
        </div>

        <div className="rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] p-3 text-xs text-[#42546D]">
          <p className="font-bold text-[#0B1F3A]">Rates, returns &amp; minimum deposit details</p>
          <p className="mt-0.5">{item.live_rate_note}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE3EE] pt-3 text-xs">
        <a
          href={item.source_url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-[36px] items-center gap-1.5 font-semibold text-[#0B1F3A] underline hover:text-[#0F7A55]"
        >
          <span>{item.source_title}</span>
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
        <span className="text-[#42546D]">Source checked: {item.last_checked_at}</span>
      </div>
    </article>
  );

  return (
    <div className="space-y-6">
      {/* 1. Beginner-Friendly Header & Glossary Toggle */}
      <section aria-label="Investments education header" className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="min-w-0 space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#0F7A55]">
            Educational Guide · Not Personalized Advice
          </p>
          <h2 className="text-2xl font-bold text-[#0B1F3A]">Understand Savings &amp; Investment Options</h2>
          <p className="max-w-2xl text-sm text-[#42546D] sm:text-base">
            Learn how common Indian options compare in risk, lock-in access, taxes, and long-term compounding — without stock tips or sales pressure.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowGlossary((v) => !v)}
          aria-expanded={showGlossary}
          className="btn-secondary inline-flex shrink-0 items-center justify-center gap-2 px-4 py-2.5 text-sm"
        >
          <BookOpen className="h-4 w-4 text-[#0B1F3A]" aria-hidden="true" />
          <span>{showGlossary ? 'Hide Financial Terms' : 'Plain-English Terms Guide'}</span>
        </button>
      </section>

      {showGlossary && (
        <section aria-label="Plain-English financial terms" className="card-surface p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#0B1F3A]">Unfamiliar Investment Terms Explained Simply</h3>
            <span className="text-xs text-[#42546D]">Beginner glossary</span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {INVESTMENT_GLOSSARY.map((item) => (
              <div key={item.term} className="card-subtle p-3.5">
                <p className="text-xs font-bold text-[#0B1F3A]">{item.term}</p>
                <p className="mt-1 text-xs leading-relaxed text-[#42546D]">{item.explanation}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 2. SEBI Investor Education & Live Market Data Banner */}
      <section aria-label="SEBI guidance and live market status" className="card-surface space-y-3 p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0B1F3A] text-[#FFFFFF]">
            <Info className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-2 text-xs text-[#42546D] sm:text-sm">
            <p className="font-semibold text-[#0B1F3A]">Important Principle Before Investing (SEBI Investor Education)</p>
            <p>
              {data?.sebi_guidance.summary ||
                'Investment choices depend on your goals, time horizon, and risk comfort. Returns are never guaranteed, and SpendWise AI does not recommend specific securities.'}
            </p>
            <div className="flex flex-wrap gap-4 pt-0.5 text-xs">
              <a
                href="https://investor.sebi.gov.in/investment-thingsbeforeinv.html"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#0B1F3A] underline hover:text-[#0F7A55]"
              >
                <span>SEBI: Things to consider before investing</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
              <a
                href="https://investor.sebi.gov.in/investment_advisor.html"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#0B1F3A] underline hover:text-[#0F7A55]"
              >
                <span>SEBI: Registered Investment Advisers</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>

        <div className="rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] p-3 text-xs text-[#42546D]">
          <strong className="text-[#0B1F3A]">Live Market Rates Not Connected:</strong>{' '}
          {data?.live_market_data_banner ||
            'Live interest rates, bond yields, and NAVs are not connected; no invented figures are shown.'}
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-[#B91C1C] bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* 3. Household Need Filter Bar */}
      <section aria-label="Filter educational categories" className="card-surface p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-[#0B1F3A]">Find Categories That Fit Your Household Need</h3>
            <p className="text-xs text-[#42546D]">
              Filter by when you need the money, how much value swing you can accept, and how quickly you need cash access.
            </p>
          </div>
          {hasFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Reset Filters</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="inv-horizon" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
              When do you need this money?
            </label>
            <select
              id="inv-horizon"
              className="input-field"
              value={goalHorizon}
              onChange={(e) => setGoalHorizon(e.target.value)}
            >
              <option value="all">Any Time Horizon</option>
              <option value="short">Short Term (Under 2 years)</option>
              <option value="medium">Medium Term (2 to 5 years)</option>
              <option value="long">Long Term (5+ years)</option>
            </select>
          </div>

          <div>
            <label htmlFor="inv-risk" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
              Risk comfort (chance of loss)
            </label>
            <select
              id="inv-risk"
              className="input-field"
              value={riskTolerance}
              onChange={(e) => setRiskTolerance(e.target.value)}
            >
              <option value="all">All Risk Profiles</option>
              <option value="low">Low (Prefer steady principal)</option>
              <option value="moderate">Moderate (Balanced ups &amp; downs)</option>
              <option value="high">Higher (Gold / equity market swings)</option>
            </select>
          </div>

          <div>
            <label htmlFor="inv-liquidity" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
              How fast might you need cash?
            </label>
            <select
              id="inv-liquidity"
              className="input-field"
              value={liquidityNeed}
              onChange={(e) => setLiquidityNeed(e.target.value)}
            >
              <option value="all">Any Access Speed</option>
              <option value="high">High (Quick withdrawal)</option>
              <option value="medium">Medium (Some wait or cost)</option>
              <option value="low">Low (Lock-in is fine)</option>
            </select>
          </div>
        </div>
      </section>

      {/* 4. Educational Category Comparison Cards */}
      {loading && !data ? (
        <div className="card-surface p-8 text-center text-sm text-[#42546D]">Loading category comparisons...</div>
      ) : (
        data && (
          <section aria-label="Savings and investment categories" className="space-y-5">
            <div>
              <h3 className="mb-3 text-lg font-bold text-[#0B1F3A]">
                Categories Matching Your Selected Need ({data.matched_options.length})
              </h3>
              {data.matched_options.length === 0 ? (
                <div className="card-surface p-6 text-sm text-[#42546D]">
                  No single category matches every selected filter simultaneously. Inspect the alternatives below or broaden one filter.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {data.matched_options.map((item) => renderCategoryCard(item, true))}
                </div>
              )}
            </div>

            {data.alternative_options_and_tradeoffs.length > 0 && (
              <div className="space-y-3">
                <button
                  type="button"
                  aria-expanded={showAlternatives}
                  onClick={() => setShowAlternatives((v) => !v)}
                  className="inline-flex min-h-[44px] items-center gap-2 text-sm font-bold text-[#0B1F3A] hover:text-[#0F7A55]"
                >
                  <span>
                    Compare Other Categories &amp; Trade-offs ({data.alternative_options_and_tradeoffs.length})
                  </span>
                  {showAlternatives ? (
                    <ChevronUp className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>

                {showAlternatives && (
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {data.alternative_options_and_tradeoffs.map((item) => renderCategoryCard(item, false))}
                  </div>
                )}
              </div>
            )}

            <div className="flex items-start gap-2.5 rounded-xl border border-[#DCE3EE] bg-[#FFFFFF] p-4 text-xs text-[#42546D]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#0B1F3A]" aria-hidden="true" />
              <p>
                <strong className="text-[#0B1F3A]">Bond &amp; Fixed-Income Risk Disclosure:</strong>{' '}
                {data.bond_risk_disclosure}
              </p>
            </div>
          </section>
        )
      )}

      {/* 5. Educational Duration, Compounding & Inflation Lab */}
      <section aria-label="Duration and compounding calculator" className="card-surface space-y-5 p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-3 border-b border-[#DCE3EE] pb-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0F7A55]/10 text-[#0F7A55]">
              <Calculator className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#0B1F3A] sm:text-lg">
                How Time &amp; Return Assumptions Change Your Money
              </h3>
              <p className="text-sm text-[#42546D]">
                Test how holding longer (1 vs. 5 vs. 10 years), compounding, and inflation affect an illustrative savings plan.
              </p>
            </div>
          </div>

          <span className="shrink-0 rounded-md border border-[#DCE3EE] bg-[#F7F9FC] px-3 py-1.5 text-xs font-semibold text-[#0B1F3A]">
            Illustrative Only — Never Guaranteed
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label htmlFor="calc-initial" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
              Starting Amount (INR)
            </label>
            <input
              id="calc-initial"
              type="number"
              min="0"
              className="input-field"
              value={initialAmt}
              onChange={(e) => setInitialAmt(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="calc-monthly" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
              Monthly Addition (INR)
            </label>
            <input
              id="calc-monthly"
              type="number"
              min="0"
              className="input-field"
              value={monthlyAmt}
              onChange={(e) => setMonthlyAmt(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="calc-return" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
              Assumed Return (% per year)
            </label>
            <input
              id="calc-return"
              type="number"
              min="0"
              max="30"
              step="0.5"
              className="input-field"
              value={assumedReturn}
              onChange={(e) => setAssumedReturn(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="calc-inflation" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
              Assumed Inflation (% per year)
            </label>
            <input
              id="calc-inflation"
              type="number"
              min="0"
              max="25"
              step="0.5"
              className="input-field"
              value={assumedInflation}
              onChange={(e) => setAssumedInflation(e.target.value)}
            />
          </div>

          <div className="flex items-end">
            <button
              type="button"
              disabled={calcBusy}
              onClick={runIllustrativeCalc}
              className="btn-primary w-full px-4 py-2.5 text-sm"
            >
              {calcBusy ? 'Calculating...' : 'Calculate Estimate'}
            </button>
          </div>
        </div>

        <p className="text-xs text-[#42546D]">
          Try changing the assumed return rate above (for example, comparing a lower fixed-return assumption against a higher market-linked assumption) to see how compounding grows over 10 years — remember that higher potential returns carry higher risk of short-term loss.
        </p>

        {calcResult && (
          <div className="space-y-5 border-t border-[#DCE3EE] pt-5">
            {/* 1-Year, 5-Year, and 10-Year Side-by-Side Comparison */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              {[
                { label: 'After 1 Year (Short Term)', row: calcResult.one_year },
                ...(fiveYearRow ? [{ label: 'After 5 Years (Medium Term)', row: fiveYearRow }] : []),
                { label: 'After 10 Years (Long Term)', row: calcResult.ten_year },
              ].map(({ label, row }) => {
                const compoundingGain = Math.max(0, row.estimated_nominal_value - row.total_contributed);
                return (
                  <div key={label} className="card-subtle space-y-2 p-4">
                    <p className="text-xs font-bold uppercase tracking-wide text-[#42546D]">{label}</p>
                    <p className="text-xl font-bold tabular-nums text-[#0F7A55]">
                      {formatInr(row.estimated_nominal_value)}
                    </p>
                    <div className="space-y-1 text-xs text-[#42546D] tabular-nums">
                      <p>
                        Money you put in: <strong className="text-[#0B1F3A]">{formatInr(row.total_contributed)}</strong>
                      </p>
                      <p>
                        Illustrative compounding gain:{' '}
                        <strong className="text-[#0F7A55]">+{formatInr(compoundingGain)}</strong>
                      </p>
                      <p>
                        Today’s buying power:{' '}
                        <strong className="text-[#0B1F3A]">{formatInr(row.estimated_real_value)}</strong>
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Visual Compounding Curve (Recharts AreaChart) */}
            {chartData.length > 0 && (
              <div className="rounded-xl border border-[#DCE3EE] bg-[#FFFFFF] p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AreaChartIcon className="h-4 w-4 text-[#0F7A55]" aria-hidden="true" />
                    <h4 className="text-sm font-bold text-[#0B1F3A]">
                      10-Year Illustrative Growth vs. Money Contributed
                    </h4>
                  </div>
                  <button
                    type="button"
                    aria-expanded={showYearlyTable}
                    onClick={() => setShowYearlyTable((v) => !v)}
                    className="inline-flex min-h-[36px] items-center gap-1 text-xs font-semibold text-[#0B1F3A] hover:text-[#0F7A55]"
                  >
                    <span>{showYearlyTable ? 'Hide year-by-year numbers' : 'View year-by-year numbers'}</span>
                    {showYearlyTable ? (
                      <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                </div>

                <p className="sr-only">
                  Over 10 years, contributing {formatInr(calcResult.ten_year.total_contributed)} reaches an illustrative value of{' '}
                  {formatInr(calcResult.ten_year.estimated_nominal_value)}, or {formatInr(calcResult.ten_year.estimated_real_value)} after assumed inflation.
                </p>

                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#DCE3EE" />
                      <XAxis dataKey="yearLabel" tick={{ fontSize: 12, fill: '#42546D' }} />
                      <YAxis tickFormatter={(v) => formatInrCompact(Number(v))} tick={{ fontSize: 11, fill: '#42546D' }} width={64} />
                      <Tooltip formatter={(val: number) => formatInr(val)} />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      <Area
                        type="monotone"
                        dataKey="nominal"
                        name="Estimated Value (Before Inflation)"
                        stroke="#0F7A55"
                        fill="#0F7A55"
                        fillOpacity={0.14}
                        strokeWidth={2}
                      />
                      <Area
                        type="monotone"
                        dataKey="real"
                        name="Today's Buying Power (After Inflation)"
                        stroke="#42546D"
                        fill="#42546D"
                        fillOpacity={0.08}
                        strokeWidth={2}
                      />
                      <Area
                        type="monotone"
                        dataKey="contributed"
                        name="Total Money You Put In"
                        stroke="#0B1F3A"
                        fill="#0B1F3A"
                        fillOpacity={0.04}
                        strokeWidth={2}
                        strokeDasharray="4 4"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>

                {showYearlyTable && (
                  <div className="mt-4 overflow-x-auto border-t border-[#DCE3EE] pt-3">
                    <table className="w-full min-w-[460px] text-left text-xs tabular-nums">
                      <thead>
                        <tr className="border-b border-[#DCE3EE] text-[#42546D]">
                          <th className="py-1.5 pr-3 font-semibold">Year</th>
                          <th className="py-1.5 pr-3 text-right font-semibold">Money Put In</th>
                          <th className="py-1.5 pr-3 text-right font-semibold">Estimated Value</th>
                          <th className="py-1.5 text-right font-semibold">Buying Power (Real)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#DCE3EE]/60">
                        {calcResult.yearly_series.map((row) => (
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
                )}
              </div>
            )}

            <div className="rounded-xl border border-[#DCE3EE] bg-[#F7F9FC] p-3.5 text-xs text-[#42546D]">
              <p>
                <strong className="text-[#0B1F3A]">Formula &amp; Assumptions:</strong>{' '}
                <code className="rounded bg-[#FFFFFF] px-1.5 py-0.5 text-[#0B1F3A]">{calcResult.formula}</code> —{' '}
                {calcResult.assumptions.join(' | ')} ({calcResult.label}).
              </p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
