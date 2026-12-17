import React, { useEffect, useState } from 'react';
import { ExternalLink, Search, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import { formatInr } from '../lib/format';
import type { SaveAndBenefitsResponse } from '../types/finance';

interface SaveBenefitsTabProps {
  householdId: string;
}

const MATCH_BADGE: Record<string, { label: string; cls: string }> = {
  may_qualify: { label: 'May qualify (subject to official verification)', cls: 'bg-[#0F7A55] text-white' },
  needs_more_details: {
    label: 'Needs more details',
    cls: 'border border-[#DCE3EE] bg-[#F7F9FC] text-[#0B1F3A]',
  },
  likely_does_not_match: {
    label: 'Likely does not match',
    cls: 'border border-[#DCE3EE] bg-[#FFFFFF] text-[#0B1F3A]/60',
  },
};

export const SaveBenefitsTab: React.FC<SaveBenefitsTabProps> = ({ householdId }) => {
  const [data, setData] = useState<SaveAndBenefitsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // User-approved optional screening inputs
  const [annualIncome, setAnnualIncome] = useState('');
  const [stateName, setStateName] = useState('');
  const [hasGirlChild, setHasGirlChild] = useState<'unknown' | 'yes' | 'no'>('unknown');
  const [hasSenior, setHasSenior] = useState<'unknown' | 'yes' | 'no'>('unknown');
  const [hasRationCard, setHasRationCard] = useState<'unknown' | 'yes' | 'no'>('unknown');

  const fetchBenefits = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getSaveAndBenefits(householdId, {
        annual_household_income_inr: annualIncome ? Number(annualIncome) : undefined,
        state_name: stateName.trim() || undefined,
        has_girl_child_under_10: hasGirlChild === 'unknown' ? undefined : hasGirlChild === 'yes',
        has_senior_citizen_60_plus: hasSenior === 'unknown' ? undefined : hasSenior === 'yes',
        has_ration_or_bpl_card: hasRationCard === 'unknown' ? undefined : hasRationCard === 'yes',
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load Save & Benefits.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBenefits();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [householdId]);

  if (loading && !data) {
    return <div className="card-surface p-6 text-sm text-[#0B1F3A]">Loading savings review & official schemes...</div>;
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-lg border border-[#B91C1C] bg-[#FFFFFF] px-4 py-3 text-sm text-[#B91C1C]">
          {error}
        </div>
      )}

      {data && (
        <>
          {/* Household Monthly Savings Summary */}
          <div className="card-surface p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#0B1F3A]">Household Monthly Savings Summary</h2>
              {data.household_monthly_savings_summary.is_sample && (
                <span className="rounded-full border border-[#DCE3EE] bg-[#F7F9FC] px-2.5 py-0.5 text-xs font-semibold text-[#0B1F3A]">
                  Sample Demo Data
                </span>
              )}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-4 md:grid-cols-4">
              <div>
                <p className="text-xs text-[#0B1F3A]/60">Confirmed Income</p>
                <p className="text-lg font-bold text-[#0F7A55]">
                  {formatInr(data.household_monthly_savings_summary.confirmed_income)}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#0B1F3A]/60">Recorded Expenses</p>
                <p className="text-lg font-bold text-[#0B1F3A]">
                  {formatInr(data.household_monthly_savings_summary.recorded_expenses)}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#0B1F3A]/60">Monthly Commitments</p>
                <p className="text-lg font-bold text-[#0B1F3A]">
                  {formatInr(data.household_monthly_savings_summary.total_commitments)}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#0B1F3A]/60">Estimated Monthly Surplus</p>
                <p
                  className={`text-lg font-bold ${
                    data.household_monthly_savings_summary.estimated_monthly_surplus < 0
                      ? 'text-[#B91C1C]'
                      : 'text-[#0F7A55]'
                  }`}
                >
                  {formatInr(data.household_monthly_savings_summary.estimated_monthly_surplus)}
                </p>
              </div>
            </div>
          </div>

          {/* Spending Review Prompts */}
          <div className="card-surface p-5">
            <h3 className="text-base font-bold text-[#0B1F3A]">Areas You May Want to Review</h3>
            <p className="mt-1 text-xs text-[#0B1F3A]/70">
              Flags below are based on your household&apos;s own transaction history and bills. Every flag is only a prompt
              to review, not proof of waste.
            </p>
            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              {data.spending_review_flags.map((flag) => (
                <div key={flag.id} className="rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="text-sm font-semibold text-[#0B1F3A]">{flag.title}</h4>
                    {flag.is_sample && (
                      <span className="rounded border border-[#DCE3EE] bg-[#FFFFFF] px-1.5 py-0.5 text-[10px] font-semibold">
                        Sample
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#0B1F3A]/80">
                    <strong>Why relevant:</strong> {flag.why_relevant}
                  </p>
                  <p className="text-xs text-[#0B1F3A]/80">
                    <strong>Possible benefit / trade-off:</strong> {flag.possible_benefit_or_cost}
                  </p>
                  <p className="text-xs text-[#0B1F3A]/70">
                    <strong>Missing details:</strong> {flag.missing_details.join(', ')}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE3EE] pt-2 text-[11px] text-[#0B1F3A]/65">
                    <span>{flag.notice}</span>
                    <span>Checked: {flag.last_checked_at}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* General Savings Strategies & Non-Security Container Comparison */}
          <div className="card-surface p-5 space-y-4">
            <div>
              <h3 className="text-base font-bold text-[#0B1F3A]">General Savings Strategies & Product Information</h3>
              <p className="mt-1 text-xs text-[#0B1F3A]/70">
                {data.ranking_transparency.scope} Formula: <code>{data.ranking_transparency.formula}</code>
              </p>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {data.general_savings_strategies.map((s) => (
                <div key={s.id} className="rounded-lg border border-[#DCE3EE] p-4 space-y-1.5">
                  <h4 className="text-sm font-semibold text-[#0B1F3A]">{s.title}</h4>
                  <p className="text-xs text-[#0B1F3A]/80">{s.why_relevant}</p>
                  <p className="text-xs text-[#0B1F3A]/70">
                    <strong>Benefit / Cost:</strong> {s.possible_benefit_or_cost}
                  </p>
                  <a
                    href={s.official_source_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#0F7A55] underline"
                  >
                    Official Source <ExternalLink className="h-3 w-3" /> (Checked: {s.last_checked_at})
                  </a>
                </div>
              ))}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#DCE3EE] uppercase text-[#0B1F3A]/60">
                    <th className="py-2 pr-3">Savings Container</th>
                    <th className="py-2 pr-3">Typical Use & Liquidity</th>
                    <th className="py-2 pr-3">Rate Status</th>
                    <th className="py-2 pr-3">Weighted Fit (Structure Only)</th>
                    <th className="py-2">Official Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE3EE]">
                  {data.savings_products_comparison.map((p) => (
                    <tr key={p.name}>
                      <td className="py-3 pr-3 font-semibold text-[#0B1F3A]">{p.name}</td>
                      <td className="py-3 pr-3 text-[#0B1F3A]/80">
                        <p>{p.typical_use}</p>
                        <p className="text-[#0B1F3A]/60">{p.liquidity}</p>
                      </td>
                      <td className="py-3 pr-3 text-[#0B1F3A]/80">{p.rate_status}</td>
                      <td className="py-3 pr-3 font-semibold text-[#0F7A55]">{p.weighted_fit_score} / 10</td>
                      <td className="py-3">
                        <a
                          href={p.official_source_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-[#0F7A55] underline"
                        >
                          Source <ExternalLink className="h-3 w-3" />
                        </a>
                        <p className="text-[10px] text-[#0B1F3A]/60">Checked: {p.last_checked_at}</p>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Benefits & Government Schemes Finder */}
          <div className="card-surface p-5 space-y-5">
            <div className="flex items-start gap-2.5">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#0F7A55]" />
              <div>
                <h3 className="text-base font-bold text-[#0B1F3A]">Official Benefits & Government Schemes Finder</h3>
                <p className="text-xs text-[#0B1F3A]/75">
                  Optional household criteria help narrow down relevant schemes. SpendWise AI never claims official
                  approval—always verify directly on myScheme, India Post, or NHA portals.
                </p>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                fetchBenefits();
              }}
              className="grid grid-cols-1 gap-3 rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] p-4 sm:grid-cols-2 lg:grid-cols-6"
            >
              <div>
                <label className="mb-1 block text-xs font-medium text-[#0B1F3A]">State / UT</label>
                <input
                  className="input-field"
                  placeholder="e.g. Karnataka"
                  value={stateName}
                  onChange={(e) => setStateName(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#0B1F3A]">Annual Income (INR)</label>
                <input
                  type="number"
                  min="0"
                  className="input-field"
                  placeholder="Optional"
                  value={annualIncome}
                  onChange={(e) => setAnnualIncome(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#0B1F3A]">Senior Citizen (60+)?</label>
                <select
                  className="input-field"
                  value={hasSenior}
                  onChange={(e) => setHasSenior(e.target.value as 'unknown' | 'yes' | 'no')}
                >
                  <option value="unknown">Use Profile / Unsure</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#0B1F3A]">Girl Child &lt; 10 yrs?</label>
                <select
                  className="input-field"
                  value={hasGirlChild}
                  onChange={(e) => setHasGirlChild(e.target.value as 'unknown' | 'yes' | 'no')}
                >
                  <option value="unknown">Unsure</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#0B1F3A]">Ration / BPL Card?</label>
                <select
                  className="input-field"
                  value={hasRationCard}
                  onChange={(e) => setHasRationCard(e.target.value as 'unknown' | 'yes' | 'no')}
                >
                  <option value="unknown">Unsure</option>
                  <option value="yes">Yes</option>
                  <option value="no">No</option>
                </select>
              </div>
              <div className="flex items-end">
                <button type="submit" className="btn-primary inline-flex w-full items-center justify-center gap-1.5 py-2 text-xs">
                  <Search className="h-3.5 w-3.5" />
                  Check Criteria
                </button>
              </div>
            </form>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {data.schemes.map((scheme) => {
                const badge = MATCH_BADGE[scheme.match_status] || MATCH_BADGE.needs_more_details;
                return (
                  <div key={scheme.id} className="rounded-lg border border-[#DCE3EE] p-4 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-bold text-[#0B1F3A]">{scheme.title}</h4>
                        <p className="text-xs text-[#0B1F3A]/60">{scheme.authority}</p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {scheme.is_sample && (
                          <span className="rounded border border-[#DCE3EE] bg-[#F7F9FC] px-1.5 py-0.5 text-[10px] font-semibold">
                            Sample Context
                          </span>
                        )}
                        <span className={`rounded px-2 py-0.5 text-[11px] font-semibold ${badge.cls}`}>{badge.label}</span>
                      </div>
                    </div>
                    <p className="text-xs text-[#0B1F3A]/85">
                      <strong>Why relevant:</strong> {scheme.why_relevant}
                    </p>
                    <p className="text-xs text-[#0B1F3A]/85">
                      <strong>Possible benefit / terms:</strong> {scheme.possible_benefit_or_cost}
                    </p>
                    {scheme.missing_eligibility_details.length > 0 && (
                      <p className="text-xs text-[#0B1F3A]/75">
                        <strong>Missing details to verify:</strong> {scheme.missing_eligibility_details.join(' ')}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE3EE] pt-2 text-xs">
                      <a
                        href={scheme.official_source_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-[#0F7A55] underline"
                      >
                        Official Portal <ExternalLink className="h-3 w-3" />
                      </a>
                      <span className="text-[11px] text-[#0B1F3A]/60">Checked: {scheme.last_checked_at}</span>
                    </div>
                    <p className="text-[11px] text-[#0B1F3A]/60">{scheme.disclaimer}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
