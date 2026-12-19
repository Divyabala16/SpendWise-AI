import React, { useEffect, useState } from 'react';
import { AlertCircle, BookOpen, ChevronDown, ChevronUp, ExternalLink, RotateCcw } from 'lucide-react';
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
    explanation: 'Earning returns both on your deposits and on previous returns that stay invested.',
  },
  {
    term: 'Today’s Buying Power (Real Value)',
    explanation: 'Estimated future value adjusted for inflation to show what it could buy in today’s money.',
  },
  {
    term: 'Liquidity & Lock-in',
    explanation: 'Liquidity is how fast you can withdraw cash; lock-in restricts early withdrawal.',
  },
  {
    term: 'DICGC ₹5 Lakh Cover',
    explanation: 'Eligible Indian bank deposits are insured up to ₹5 lakh per depositor per bank under DICGC rules.',
  },
];

export const InvestmentsTab: React.FC<InvestmentsTabProps> = ({ householdId }) => {
  const [goalHorizon, setGoalHorizon] = useState('all');
  const [riskTolerance, setRiskTolerance] = useState('all');
  const [liquidityNeed, setLiquidityNeed] = useState('all');
  const [data, setData] = useState<InvestmentsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showAlternatives, setShowAlternatives] = useState(false);
  const [showGlossary, setShowGlossary] = useState(false);
  const [showYearlyTable, setShowYearlyTable] = useState(false);
  const [showBondDisclosure, setShowBondDisclosure] = useState(false);
  const [expandedCardIds, setExpandedCardIds] = useState<Record<string, boolean>>({});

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
      setError(err instanceof Error ? err.message : 'Unable to load categories.');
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
      setError('Enter valid non-negative amounts, return (0–30%), and inflation (0–25%).');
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
      setError(err instanceof Error ? err.message : 'Failed to calculate compounding.');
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

  const renderCategoryRow = (item: InvestmentComparisonItem, isMatched: boolean) => {
    const detailsOpen = Boolean(expandedCardIds[item.id]);
    const riskLower = item.risk_level.toLowerCase();
    const riskBadgeClass = riskLower.includes('low')
      ? 'border-[#16C79A]/30 bg-[#16C79A]/15 text-[#16C79A]'
      : riskLower.includes('moderate')
        ? 'border-[#D9B66F]/30 bg-[#D9B66F]/15 text-[#D9B66F]'
        : 'border-[#E47777]/30 bg-[#E47777]/15 text-[#E47777]';

    return (
      <article
        key={item.id}
        className={`rounded-xl border bg-[#121E19] p-4 transition-colors ${
          isMatched ? 'border-[#24372E]' : 'border-[#1D2E26]'
        }`}
      >
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-sm font-semibold text-[#E7F0EA]">{item.category}</h4>
              <span className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${riskBadgeClass}`}>
                {item.risk_level}
              </span>
            </div>
            <p className="text-xs text-[#91A49A]">{item.typical_goals}</p>
          </div>

          <div className="flex shrink-0 items-center justify-between gap-4 sm:justify-end">
            <div className="sm:text-right">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#66796F]">Horizon</p>
              <p className="max-w-[200px] truncate text-xs font-medium text-[#E7F0EA]">{item.time_horizon}</p>
            </div>
            <button
              type="button"
              aria-expanded={detailsOpen}
              onClick={() => setExpandedCardIds((prev) => ({ ...prev, [item.id]: !detailsOpen }))}
              className="btn-secondary inline-flex shrink-0 items-center gap-1 px-2.5 py-1 text-xs text-[#16C79A]"
            >
              <span>{detailsOpen ? 'Hide details' : 'View details'}</span>
              {detailsOpen ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {detailsOpen && (
          <div className="mt-3 space-y-2.5 border-t border-[#24372E] pt-3 text-xs">
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <dt className="text-[#66796F]">Lock-in / Access</dt>
                <dd className="mt-0.5 text-[#E7F0EA]">{item.liquidity}</dd>
              </div>
              <div>
                <dt className="text-[#66796F]">Return Info</dt>
                <dd className="mt-0.5 text-[#E7F0EA]">{item.live_rate_note}</dd>
              </div>
              <div>
                <dt className="text-[#66796F]">Costs &amp; Tax</dt>
                <dd className="mt-0.5 text-[#91A49A]">{item.costs}</dd>
              </div>
              <div>
                <dt className="text-[#66796F]">Trade-offs</dt>
                <dd className="mt-0.5 text-[#91A49A]">{item.trade_offs}</dd>
              </div>
            </dl>
            <div className="flex justify-end border-t border-[#1D2E26] pt-2">
              <a
                href={item.source_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-medium text-[#16C79A] hover:underline"
              >
                <span>{item.source_title}</span>
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </div>
          </div>
        )}
      </article>
    );
  };

  return (
    <div className="space-y-4">
      {/* 1. Header (My-ui.docx Page 3) */}
      <section aria-label="Investments header" className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-[#E7F0EA] sm:text-2xl">Investments</h2>
          <p className="text-xs text-[#91A49A]">Compare general investment categories in India for educational planning.</p>
        </div>

        <div className="flex items-center gap-2">
          <span className="inline-flex items-center rounded-full border border-[#24372E] bg-[#121E19] px-2.5 py-1 text-[11px] text-[#91A49A]">
            Live rates not connected
          </span>
          <button
            type="button"
            onClick={() => setShowGlossary((v) => !v)}
            aria-expanded={showGlossary}
            className="btn-secondary inline-flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-xs"
          >
            <BookOpen className="h-3.5 w-3.5 text-[#16C79A]" aria-hidden="true" />
            <span>{showGlossary ? 'Hide terms' : 'Terms'}</span>
          </button>
        </div>
      </section>

      {showGlossary && (
        <section aria-label="Terms guide" className="card-surface grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
          {INVESTMENT_GLOSSARY.map((item) => (
            <div key={item.term} className="card-subtle p-3">
              <p className="text-xs font-semibold text-[#16C79A]">{item.term}</p>
              <p className="mt-1 text-xs text-[#91A49A]">{item.explanation}</p>
            </div>
          ))}
        </section>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-[#E47777]/40 bg-[#E47777]/10 px-4 py-3 text-xs text-[#E47777]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {/* 2. Compact 3-Filter Strip */}
      <section aria-label="Filter categories" className="card-surface p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <div>
            <label htmlFor="inv-horizon" className="mb-1 block text-[11px] font-medium text-[#91A49A]">
              Time Horizon
            </label>
            <select
              id="inv-horizon"
              className="input-field"
              value={goalHorizon}
              onChange={(e) => setGoalHorizon(e.target.value)}
            >
              <option value="all">All Horizons</option>
              <option value="short">Short (&lt;2 years)</option>
              <option value="medium">Medium (2–5 years)</option>
              <option value="long">Long (5+ years)</option>
            </select>
          </div>

          <div>
            <label htmlFor="inv-risk" className="mb-1 block text-[11px] font-medium text-[#91A49A]">
              Risk Level
            </label>
            <select
              id="inv-risk"
              className="input-field"
              value={riskTolerance}
              onChange={(e) => setRiskTolerance(e.target.value)}
            >
              <option value="all">All Risk Profiles</option>
              <option value="low">Low</option>
              <option value="moderate">Moderate</option>
              <option value="high">Higher</option>
            </select>
          </div>

          <div>
            <label htmlFor="inv-liquidity" className="mb-1 block text-[11px] font-medium text-[#91A49A]">
              Liquidity Need
            </label>
            <select
              id="inv-liquidity"
              className="input-field"
              value={liquidityNeed}
              onChange={(e) => setLiquidityNeed(e.target.value)}
            >
              <option value="all">Any Liquidity</option>
              <option value="high">High (Quick access)</option>
              <option value="medium">Medium</option>
              <option value="low">Low (Lock-in fine)</option>
            </select>
          </div>

          {hasFilters && (
            <div className="flex items-end">
              <button
                type="button"
                onClick={resetFilters}
                className="btn-secondary inline-flex w-full items-center justify-center gap-1.5 px-3 py-2 text-xs"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Reset</span>
              </button>
            </div>
          )}
        </div>
      </section>

      {/* 3. Matching Categories Stacked Rows (My-ui.docx Page 3) */}
      {loading && !data ? (
        <div className="card-surface p-8 text-center text-sm text-[#91A49A]">Loading investment categories...</div>
      ) : (
        data && (
          <section aria-label="Investment categories" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-[#E7F0EA]">
                Matching Categories ({data.matched_options.length})
              </h3>
              <span className="text-[11px] text-[#66796F]">Select any option for full details</span>
            </div>
            {data.matched_options.length === 0 ? (
              <p className="card-surface p-5 text-xs text-[#91A49A]">
                No category matches every selected filter. Broaden one filter or view other categories below.
              </p>
            ) : (
              <div className="space-y-2.5">
                {data.matched_options.map((item) => renderCategoryRow(item, true))}
              </div>
            )}

            {data.alternative_options_and_tradeoffs.length > 0 && (
              <div className="space-y-2.5">
                <button
                  type="button"
                  aria-expanded={showAlternatives}
                  onClick={() => setShowAlternatives((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#16C79A] hover:underline"
                >
                  <span>
                    {showAlternatives
                      ? 'Hide other categories'
                      : `Show other categories (${data.alternative_options_and_tradeoffs.length})`}
                  </span>
                  {showAlternatives ? (
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>

                {showAlternatives && (
                  <div className="space-y-2.5">
                    {data.alternative_options_and_tradeoffs.map((item) => renderCategoryRow(item, false))}
                  </div>
                )}
              </div>
            )}
          </section>
        )
      )}

      {/* 4. Illustrative Compounding Calculator (My-ui.docx Page 3) */}
      <section aria-label="Compounding calculator" className="card-surface space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#24372E] pb-3">
          <div>
            <h3 className="text-sm font-semibold text-[#E7F0EA]">Illustrative Compounding Calculator</h3>
            <p className="text-[11px] text-[#66796F]">Estimate 1-year and 10-year outcomes using your own assumptions</p>
          </div>
          <span className="text-[11px] text-[#66796F]">Illustrative only · Not guaranteed</span>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <div>
            <label htmlFor="calc-initial" className="mb-1 block text-[11px] text-[#91A49A]">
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
            <label htmlFor="calc-monthly" className="mb-1 block text-[11px] text-[#91A49A]">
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
            <label htmlFor="calc-return" className="mb-1 block text-[11px] text-[#91A49A]">
              Assumed Return (% p.a.)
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
            <label htmlFor="calc-inflation" className="mb-1 block text-[11px] text-[#91A49A]">
              Assumed Inflation (% p.a.)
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
          <div className="col-span-2 flex items-end lg:col-span-1">
            <button type="button" disabled={calcBusy} onClick={runIllustrativeCalc} className="btn-primary w-full px-3 py-2 text-xs">
              {calcBusy ? 'Calculating...' : 'Calculate'}
            </button>
          </div>
        </div>

        {calcResult && (
          <div className="space-y-4 border-t border-[#24372E] pt-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {[
                { label: '1-Year Scenario (Estimated)', row: calcResult.one_year },
                ...(fiveYearRow ? [{ label: '5-Year Scenario (Estimated)', row: fiveYearRow }] : []),
                { label: '10-Year Scenario (Estimated)', row: calcResult.ten_year },
              ].map(({ label, row }) => (
                <div key={label} className="card-subtle p-3.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#66796F]">{label}</p>
                  <p className="mt-1 text-xl font-bold tabular-nums text-[#16C79A]">
                    {formatInr(row.estimated_nominal_value)}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#91A49A] tabular-nums">
                    Contributed {formatInr(row.total_contributed)} · Real {formatInr(row.estimated_real_value)}
                  </p>
                </div>
              ))}
            </div>

            {chartData.length > 0 && (
              <div className="space-y-3">
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData} margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#24372E" vertical={false} />
                      <XAxis dataKey="yearLabel" tick={{ fontSize: 11, fill: '#66796F' }} tickLine={false} axisLine={false} />
                      <YAxis tickFormatter={(v) => formatInrCompact(Number(v))} tick={{ fontSize: 11, fill: '#66796F' }} width={58} tickLine={false} axisLine={false} />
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
                      <Legend wrapperStyle={{ fontSize: '11px', color: '#91A49A' }} />
                      <Area type="monotone" dataKey="nominal" name="Estimated Value" stroke="#16C79A" fill="#16C79A" fillOpacity={0.16} strokeWidth={2} />
                      <Area type="monotone" dataKey="real" name="Today's Money" stroke="#D9B66F" fill="#D9B66F" fillOpacity={0.08} strokeWidth={2} />
                      <Area type="monotone" dataKey="contributed" name="Put In" stroke="#66796F" fill="#66796F" fillOpacity={0.04} strokeWidth={2} strokeDasharray="4 4" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>

                <button
                  type="button"
                  aria-expanded={showYearlyTable}
                  onClick={() => setShowYearlyTable((v) => !v)}
                  className="text-xs font-semibold text-[#16C79A] hover:underline"
                >
                  {showYearlyTable ? 'Hide yearly table' : 'Year-by-year table'}
                </button>

                {showYearlyTable && (
                  <div className="overflow-x-auto rounded-lg border border-[#24372E]">
                    <table className="w-full min-w-[420px] text-left text-xs tabular-nums">
                      <thead className="bg-[#172720]">
                        <tr className="border-b border-[#24372E] text-[#91A49A]">
                          <th className="px-3 py-1.5 font-medium">Year</th>
                          <th className="px-3 py-1.5 text-right font-medium">Put In</th>
                          <th className="px-3 py-1.5 text-right font-medium">Estimated Value</th>
                          <th className="px-3 py-1.5 text-right font-medium">Today&apos;s Value</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#1D2E26]">
                        {calcResult.yearly_series.map((row) => (
                          <tr key={row.year}>
                            <td className="px-3 py-1.5 font-semibold text-[#E7F0EA]">Year {row.year}</td>
                            <td className="px-3 py-1.5 text-right text-[#91A49A]">{formatInr(row.total_contributed)}</td>
                            <td className="px-3 py-1.5 text-right font-semibold text-[#16C79A]">
                              {formatInr(row.estimated_nominal_value)}
                            </td>
                            <td className="px-3 py-1.5 text-right text-[#E7F0EA]">{formatInr(row.estimated_real_value)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 5. Risk Disclosures & SEBI Guidance */}
      <section aria-label="Risk disclosures" className="card-surface space-y-2 p-4 text-xs text-[#91A49A]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="font-medium text-[#E7F0EA]">
            Risk Disclosures &amp; SEBI Guidance — market returns are not guaranteed and live rates are not connected.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <a
              href="https://investor.sebi.gov.in/investment-thingsbeforeinv.html"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-[#16C79A] hover:underline"
            >
              <span>SEBI Investor Guide</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
            {data?.bond_risk_disclosure && (
              <button
                type="button"
                aria-expanded={showBondDisclosure}
                onClick={() => setShowBondDisclosure((v) => !v)}
                className="font-semibold text-[#91A49A] hover:text-[#E7F0EA]"
              >
                {showBondDisclosure ? 'Hide disclosures' : 'View disclosures'}
              </button>
            )}
          </div>
        </div>

        {showBondDisclosure && (
          <div className="space-y-1.5 border-t border-[#24372E] pt-2.5 text-[#91A49A]">
            <p>{data?.sebi_guidance.summary || 'Consult a SEBI-registered Investment Adviser for personalized advice.'}</p>
            {data?.bond_risk_disclosure && <p>{data.bond_risk_disclosure}</p>}
          </div>
        )}
      </section>
    </div>
  );
};
