import React, { useEffect, useState } from 'react';
import { BookOpen, Calculator, ChevronDown, ChevronUp, ExternalLink, Info } from 'lucide-react';
import { api } from '../lib/api';
import { formatInr } from '../lib/format';
import type { InvestmentComparisonItem, InvestmentsResponse, ProjectionResponse } from '../types/finance';

interface InvestmentsTabProps {
  householdId: string;
}

export const InvestmentsTab: React.FC<InvestmentsTabProps> = ({ householdId }) => {
  const [goalHorizon, setGoalHorizon] = useState('all');
  const [riskTolerance, setRiskTolerance] = useState('all');
  const [liquidityNeed, setLiquidityNeed] = useState('all');
  const [data, setData] = useState<InvestmentsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAlternatives, setShowAlternatives] = useState(true);

  // Illustrative return calculator (uses backend deterministic projection engine)
  const [initialAmt, setInitialAmt] = useState('50000');
  const [monthlyAmt, setMonthlyAmt] = useState('5000');
  const [assumedReturn, setAssumedReturn] = useState('7.0');
  const [assumedInflation, setAssumedInflation] = useState('5.0');
  const [calcResult, setCalcResult] = useState<ProjectionResponse | null>(null);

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
      setError(err instanceof Error ? err.message : 'Unable to load investment comparisons.');
    } finally {
      setLoading(false);
    }
  };

  const runIllustrativeCalc = async () => {
    try {
      const res = await api.calculateProjections(householdId, {
        initial_savings: Number(initialAmt || 0),
        monthly_contribution: Number(monthlyAmt || 0),
        annual_contribution_step_up_pct: 0,
        assumed_annual_return_pct: Number(assumedReturn || 0),
        assumed_inflation_pct: Number(assumedInflation || 0),
      });
      setCalcResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to compute illustrative estimate.');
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

  const renderCategoryCard = (item: InvestmentComparisonItem, isMatched: boolean) => (
    <div key={item.id} className="card-surface space-y-3 p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h4 className="text-base font-bold text-[#0F172A]">{item.category}</h4>
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
            isMatched
              ? 'bg-[#ECFDF5] text-[#059669] ring-1 ring-[#A7F3D0]'
              : 'bg-[#F8FAFC] text-[#475569] ring-1 ring-[#E2E8F0]'
          }`}
        >
          {isMatched ? 'Matches Selected Filters' : 'Alternative / Trade-off'}
        </span>
      </div>

      <p className="text-xs font-semibold text-[#4F46E5]">{item.match_explanation}</p>

      <div className="grid grid-cols-1 gap-2.5 text-xs text-[#334155] sm:grid-cols-2">
        <div>
          <strong className="text-[#0F172A]">Typical Goal:</strong> {item.typical_goals}
        </div>
        <div>
          <strong className="text-[#0F172A]">Time Horizon:</strong> {item.time_horizon}
        </div>
        <div>
          <strong className="text-[#0F172A]">Liquidity:</strong> {item.liquidity}
        </div>
        <div>
          <strong className="text-[#0F172A]">Risk Profile:</strong> {item.risk_level}
        </div>
        <div>
          <strong className="text-[#0F172A]">Costs &amp; Taxes:</strong> {item.costs}
        </div>
        <div>
          <strong className="text-[#0F172A]">Trade-offs:</strong> {item.trade_offs}
        </div>
      </div>

      <div className="card-subtle p-2.5 text-xs text-[#475569]">
        <strong className="text-[#0F172A]">Live Rate / Yield Status:</strong> Source not connected — {item.live_rate_note}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-2.5 text-xs">
        <a
          href={item.source_url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 font-semibold text-[#4F46E5] underline"
        >
          {item.source_title} <ExternalLink className="h-3 w-3" />
        </a>
        <span className="text-[#64748B]">Checked: {item.last_checked_at}</span>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Live Data & SEBI Guidance Header */}
      <div className="hero-header-wash space-y-3 p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#4F46E5]">
            <BookOpen className="h-5 w-5" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-lg font-bold text-[#0F172A] sm:text-xl">
              General Savings &amp; Investment Education (India)
            </h2>
            {data && <p className="text-xs text-[#475569]">{data.sebi_guidance.summary}</p>}
            <div className="flex flex-wrap gap-4 pt-1 text-xs">
              <a
                href="https://investor.sebi.gov.in/investment-thingsbeforeinv.html"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#4F46E5] underline"
              >
                SEBI: Factors to consider before investing <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href="https://investor.sebi.gov.in/investment_advisor.html"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#4F46E5] underline"
              >
                SEBI: Registered Investment Advisers <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
        </div>

        <div className="flex items-start gap-2 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-3 text-xs text-[#475569]">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#4F46E5]" />
          <span>
            <strong className="text-[#0F172A]">Live Market Data: Source not connected.</strong>{' '}
            {data?.live_market_data_banner ||
              'Live interest rates, bond yields, and NAVs are not connected; no invented rates or product ratings are displayed.'}
          </span>
        </div>
      </div>

      {/* Filters */}
      <div className="card-surface p-5">
        <h3 className="mb-3 text-sm font-bold text-[#0F172A]">Filter Educational Categories by Household Need</h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0F172A]">Goal Time Horizon</label>
            <select className="input-field" value={goalHorizon} onChange={(e) => setGoalHorizon(e.target.value)}>
              <option value="all">All Horizons</option>
              <option value="short">Short Term (&lt; 2 years)</option>
              <option value="medium">Medium Term (2 - 5 years)</option>
              <option value="long">Long Term (5+ years)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0F172A]">General Risk Comfort</label>
            <select className="input-field" value={riskTolerance} onChange={(e) => setRiskTolerance(e.target.value)}>
              <option value="all">All Risk Profiles</option>
              <option value="low">Low (Capital Preservation Focus)</option>
              <option value="moderate">Moderate (Balanced / Hybrid)</option>
              <option value="high">Higher (Commodity / Equity Volatility)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0F172A]">Liquidity Need</label>
            <select className="input-field" value={liquidityNeed} onChange={(e) => setLiquidityNeed(e.target.value)}>
              <option value="all">Any Liquidity</option>
              <option value="high">High (Quick Access)</option>
              <option value="medium">Medium</option>
              <option value="low">Low (Locked-in OK)</option>
            </select>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#DC2626]">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="card-surface p-6 text-sm text-[#475569]">Loading category comparisons...</div>
      ) : (
        data && (
          <div className="space-y-6">
            <div>
              <h3 className="mb-3 text-base font-bold text-[#0F172A]">
                Options Matching Your Selected Filters ({data.matched_options.length})
              </h3>
              {data.matched_options.length === 0 ? (
                <div className="card-surface p-5 text-sm text-[#475569]">
                  No single category matches every selected filter simultaneously. Review alternatives below or broaden one filter.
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
                  onClick={() => setShowAlternatives((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0F172A] hover:text-[#4F46E5]"
                >
                  <span>Alternatives &amp; Trade-offs ({data.alternative_options_and_tradeoffs.length})</span>
                  {showAlternatives ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>
                {showAlternatives && (
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {data.alternative_options_and_tradeoffs.map((item) => renderCategoryCard(item, false))}
                  </div>
                )}
              </div>
            )}

            <div className="card-subtle p-4 text-xs text-[#475569]">
              <strong className="text-[#0F172A]">Bond &amp; Fixed-Income Risk Disclosure:</strong>{' '}
              {data.bond_risk_disclosure}
            </div>
          </div>
        )
      )}

      {/* Illustrative Return Calculator */}
      <div className="card-surface space-y-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#ECFDF5] text-[#059669]">
              <Calculator className="h-5 w-5" />
            </div>
            <h3 className="text-base font-bold text-[#0F172A]">Illustrative Compounding Calculator</h3>
          </div>
          <span className="rounded-full bg-[#F8FAFC] px-3 py-1 text-xs font-semibold text-[#475569] ring-1 ring-[#E2E8F0]">
            Estimate (User Assumptions Only)
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0F172A]">Starting Amount (INR)</label>
            <input type="number" min="0" className="input-field" value={initialAmt} onChange={(e) => setInitialAmt(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0F172A]">Monthly Addition (INR)</label>
            <input type="number" min="0" className="input-field" value={monthlyAmt} onChange={(e) => setMonthlyAmt(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0F172A]">Assumed Return (% p.a.)</label>
            <input type="number" min="0" max="30" step="0.5" className="input-field" value={assumedReturn} onChange={(e) => setAssumedReturn(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0F172A]">Assumed Inflation (% p.a.)</label>
            <input type="number" min="0" max="25" step="0.5" className="input-field" value={assumedInflation} onChange={(e) => setAssumedInflation(e.target.value)} />
          </div>
          <div className="flex items-end">
            <button type="button" onClick={runIllustrativeCalc} className="btn-primary w-full py-2 text-sm">
              Calculate Estimate
            </button>
          </div>
        </div>

        {calcResult && (
          <div className="card-subtle space-y-2 p-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-semibold text-[#64748B]">1-Year Scenario (Estimated)</p>
                <p className="text-lg font-bold tabular-nums text-[#059669]">
                  {formatInr(calcResult.one_year.estimated_nominal_value)}
                </p>
                <p className="text-xs text-[#475569]">
                  Contributed: {formatInr(calcResult.one_year.total_contributed)} · Inflation-adjusted:{' '}
                  {formatInr(calcResult.one_year.estimated_real_value)}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-[#64748B]">10-Year Scenario (Estimated)</p>
                <p className="text-lg font-bold tabular-nums text-[#4F46E5]">
                  {formatInr(calcResult.ten_year.estimated_nominal_value)}
                </p>
                <p className="text-xs text-[#475569]">
                  Contributed: {formatInr(calcResult.ten_year.total_contributed)} · Inflation-adjusted:{' '}
                  {formatInr(calcResult.ten_year.estimated_real_value)}
                </p>
              </div>
            </div>
            <p className="text-[11px] text-[#64748B]">
              Formula: <code>{calcResult.formula}</code>. {calcResult.label}.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
