import React, { useEffect, useState } from 'react';
import { BookOpen, Calculator, ExternalLink, Info } from 'lucide-react';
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
    <div key={item.id} className="card-surface p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h4 className="text-base font-bold text-[#0B1F3A]">{item.category}</h4>
        <span
          className={`rounded px-2.5 py-0.5 text-xs font-semibold ${
            isMatched ? 'bg-[#0F7A55] text-white' : 'border border-[#DCE3EE] bg-[#F7F9FC] text-[#0B1F3A]'
          }`}
        >
          {isMatched ? 'Matches Selected Filters' : 'Alternative / Trade-off'}
        </span>
      </div>

      <p className="text-xs font-medium text-[#0F7A55]">{item.match_explanation}</p>

      <div className="grid grid-cols-1 gap-2.5 text-xs text-[#0B1F3A]/85 sm:grid-cols-2">
        <div>
          <strong>Typical Goal:</strong> {item.typical_goals}
        </div>
        <div>
          <strong>Time Horizon:</strong> {item.time_horizon}
        </div>
        <div>
          <strong>Liquidity:</strong> {item.liquidity}
        </div>
        <div>
          <strong>Risk Profile:</strong> {item.risk_level}
        </div>
        <div>
          <strong>Costs & Taxes:</strong> {item.costs}
        </div>
        <div>
          <strong>Trade-offs:</strong> {item.trade_offs}
        </div>
      </div>

      <div className="rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] p-2.5 text-xs text-[#0B1F3A]/80">
        <strong>Live Rate / Yield Status:</strong> Source not connected — {item.live_rate_note}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE3EE] pt-2.5 text-xs">
        <a
          href={item.source_url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 font-medium text-[#0F7A55] underline"
        >
          {item.source_title} <ExternalLink className="h-3 w-3" />
        </a>
        <span className="text-[#0B1F3A]/60">Checked: {item.last_checked_at}</span>
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Live Data & SEBI Guidance Banner */}
      <div className="card-surface p-5 space-y-3">
        <div className="flex items-start gap-2.5">
          <BookOpen className="mt-0.5 h-5 w-5 shrink-0 text-[#0F7A55]" />
          <div className="space-y-1.5">
            <h2 className="text-base font-bold text-[#0B1F3A]">
              General Savings & Investment Education (India)
            </h2>
            {data && (
              <p className="text-xs text-[#0B1F3A]/85">{data.sebi_guidance.summary}</p>
            )}
            <div className="flex flex-wrap gap-4 pt-1 text-xs">
              <a
                href="https://investor.sebi.gov.in/investment-thingsbeforeinv.html"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#0F7A55] underline"
              >
                SEBI: Factors to consider before investing <ExternalLink className="h-3 w-3" />
              </a>
              <a
                href="https://investor.sebi.gov.in/investment_advisor.html"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#0F7A55] underline"
              >
                SEBI: Registered Investment Advisers <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
        </div>

        <div className="flex items-start gap-2 rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] p-3 text-xs text-[#0B1F3A]/80">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0B1F3A]" />
          <span>
            <strong>Live Market Data: Source not connected.</strong>{' '}
            {data?.live_market_data_banner ||
              'Live interest rates, bond yields, and NAVs are not connected; no invented rates or product ratings are displayed.'}
          </span>
        </div>
      </div>

      {/* Filters */}
      <div className="card-surface p-5">
        <h3 className="mb-3 text-sm font-bold text-[#0B1F3A]">Filter Educational Categories by Household Need</h3>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0B1F3A]">Goal Time Horizon</label>
            <select className="input-field" value={goalHorizon} onChange={(e) => setGoalHorizon(e.target.value)}>
              <option value="all">All Horizons</option>
              <option value="short">Short Term (&lt; 2 years)</option>
              <option value="medium">Medium Term (2 - 5 years)</option>
              <option value="long">Long Term (5+ years)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0B1F3A]">General Risk Comfort</label>
            <select className="input-field" value={riskTolerance} onChange={(e) => setRiskTolerance(e.target.value)}>
              <option value="all">All Risk Profiles</option>
              <option value="low">Low (Capital Preservation Focus)</option>
              <option value="moderate">Moderate (Balanced / Hybrid)</option>
              <option value="high">Higher (Commodity / Equity Volatility)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0B1F3A]">Liquidity Need</label>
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
        <div className="rounded-lg border border-[#B91C1C] bg-[#FFFFFF] px-4 py-3 text-sm text-[#B91C1C]">{error}</div>
      )}

      {loading && !data ? (
        <div className="card-surface p-6 text-sm text-[#0B1F3A]">Loading category comparisons...</div>
      ) : (
        data && (
          <div className="space-y-6">
            <div>
              <h3 className="mb-3 text-base font-bold text-[#0B1F3A]">
                Options Matching Your Selected Filters ({data.matched_options.length})
              </h3>
              {data.matched_options.length === 0 ? (
                <div className="card-surface p-5 text-sm text-[#0B1F3A]/80">
                  No single category matches every selected filter simultaneously. Review the alternatives and trade-offs
                  below or broaden one filter.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {data.matched_options.map((item) => renderCategoryCard(item, true))}
                </div>
              )}
            </div>

            {data.alternative_options_and_tradeoffs.length > 0 && (
              <div>
                <h3 className="mb-3 text-base font-bold text-[#0B1F3A]">
                  Alternatives & Trade-offs ({data.alternative_options_and_tradeoffs.length})
                </h3>
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {data.alternative_options_and_tradeoffs.map((item) => renderCategoryCard(item, false))}
                </div>
              </div>
            )}

            <div className="card-surface p-4 text-xs text-[#0B1F3A]/80">
              <strong>Bond & Fixed-Income Risk Disclosure:</strong> {data.bond_risk_disclosure}
            </div>
          </div>
        )
      )}

      {/* Illustrative Return Calculator (Clearly Labeled Estimate) */}
      <div className="card-surface p-6 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calculator className="h-5 w-5 text-[#0F7A55]" />
            <h3 className="text-base font-bold text-[#0B1F3A]">Illustrative Compounding Calculator</h3>
          </div>
          <span className="rounded border border-[#DCE3EE] bg-[#F7F9FC] px-2.5 py-0.5 text-xs font-semibold text-[#0B1F3A]">
            Estimate (User Assumptions Only)
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0B1F3A]">Starting Amount (INR)</label>
            <input type="number" min="0" className="input-field" value={initialAmt} onChange={(e) => setInitialAmt(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0B1F3A]">Monthly Addition (INR)</label>
            <input type="number" min="0" className="input-field" value={monthlyAmt} onChange={(e) => setMonthlyAmt(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0B1F3A]">Assumed Return (% p.a.)</label>
            <input type="number" min="0" max="30" step="0.5" className="input-field" value={assumedReturn} onChange={(e) => setAssumedReturn(e.target.value)} />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[#0B1F3A]">Assumed Inflation (% p.a.)</label>
            <input type="number" min="0" max="25" step="0.5" className="input-field" value={assumedInflation} onChange={(e) => setAssumedInflation(e.target.value)} />
          </div>
          <div className="flex items-end">
            <button type="button" onClick={runIllustrativeCalc} className="btn-primary w-full py-2 text-sm">
              Calculate Estimate
            </button>
          </div>
        </div>

        {calcResult && (
          <div className="space-y-2 rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] p-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-semibold text-[#0B1F3A]/60">1-Year Scenario (Estimated)</p>
                <p className="text-lg font-bold text-[#0F7A55]">{formatInr(calcResult.one_year.estimated_nominal_value)}</p>
                <p className="text-xs text-[#0B1F3A]/75">
                  Contributed: {formatInr(calcResult.one_year.total_contributed)} · Inflation-adjusted:{' '}
                  {formatInr(calcResult.one_year.estimated_real_value)}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-[#0B1F3A]/60">10-Year Scenario (Estimated)</p>
                <p className="text-lg font-bold text-[#0F7A55]">{formatInr(calcResult.ten_year.estimated_nominal_value)}</p>
                <p className="text-xs text-[#0B1F3A]/75">
                  Contributed: {formatInr(calcResult.ten_year.total_contributed)} · Inflation-adjusted:{' '}
                  {formatInr(calcResult.ten_year.estimated_real_value)}
                </p>
              </div>
            </div>
            <p className="text-[11px] text-[#0B1F3A]/70">
              Formula: <code>{calcResult.formula}</code>. {calcResult.label}.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
