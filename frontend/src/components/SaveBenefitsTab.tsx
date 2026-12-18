import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink, PiggyBank, Search, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api';
import { formatInr } from '../lib/format';
import type { SaveAndBenefitsResponse } from '../types/finance';
import { HorizontalScrollStrip } from './HorizontalScrollStrip';

interface SaveBenefitsTabProps {
  householdId: string;
}

const MATCH_BADGE: Record<string, { label: string; cls: string }> = {
  may_qualify: { label: 'May qualify (verify officially)', cls: 'bg-[#ECFDF5] text-[#059669] ring-1 ring-[#A7F3D0]' },
  needs_more_details: {
    label: 'Needs more details',
    cls: 'bg-[#EEF2FF] text-[#4F46E5] ring-1 ring-[#C7D2FE]',
  },
  likely_does_not_match: {
    label: 'Likely does not match',
    cls: 'bg-[#F8FAFC] text-[#64748B] ring-1 ring-[#E2E8F0]',
  },
};

export const SaveBenefitsTab: React.FC<SaveBenefitsTabProps> = ({ householdId }) => {
  const [data, setData] = useState<SaveAndBenefitsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showRankingDetails, setShowRankingDetails] = useState(false);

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
    return <div className="card-surface p-6 text-sm text-[#475569]">Loading savings review &amp; official schemes...</div>;
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#DC2626]">
          {error}
        </div>
      )}

      {data && (
        <>
          {/* Header + Monthly Surplus Horizontal Strip */}
          <div className="hero-header-wash space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#4F46E5]">
                  <PiggyBank className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-[#0F172A] sm:text-xl">Save &amp; Official Benefits</h2>
                  <p className="text-xs text-[#475569]">
                    Non-judgmental spending prompts, savings vehicles, and official Indian benefit portals.
                  </p>
                </div>
              </div>
              {data.household_monthly_savings_summary.is_sample && (
                <span className="rounded-full bg-[#FFFFFF] px-3 py-1 text-xs font-semibold text-[#475569] ring-1 ring-[#E2E8F0]">
                  Sample Demo Data
                </span>
              )}
            </div>

            <HorizontalScrollStrip ariaLabel="Monthly savings summary" itemGapClass="gap-3">
              <div className="card-surface min-w-[180px] flex-1 snap-start p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">Confirmed Income</p>
                <p className="mt-1 text-lg font-bold tabular-nums text-[#059669]">
                  {formatInr(data.household_monthly_savings_summary.confirmed_income)}
                </p>
              </div>
              <div className="card-surface min-w-[180px] flex-1 snap-start p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">Recorded Expenses</p>
                <p className="mt-1 text-lg font-bold tabular-nums text-[#0F172A]">
                  {formatInr(data.household_monthly_savings_summary.recorded_expenses)}
                </p>
              </div>
              <div className="card-surface min-w-[180px] flex-1 snap-start p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">Monthly Commitments</p>
                <p className="mt-1 text-lg font-bold tabular-nums text-[#4F46E5]">
                  {formatInr(data.household_monthly_savings_summary.total_commitments)}
                </p>
              </div>
              <div className="card-surface min-w-[180px] flex-1 snap-start p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">Estimated Surplus</p>
                <p
                  className={`mt-1 text-lg font-bold tabular-nums ${
                    data.household_monthly_savings_summary.estimated_monthly_surplus < 0
                      ? 'text-[#DC2626]'
                      : 'text-[#059669]'
                  }`}
                >
                  {formatInr(data.household_monthly_savings_summary.estimated_monthly_surplus)}
                </p>
              </div>
            </HorizontalScrollStrip>
          </div>

          {/* Spending Review Prompts */}
          <div className="card-surface space-y-4 p-5">
            <div>
              <h3 className="text-base font-bold text-[#0F172A]">Areas You May Want to Review</h3>
              <p className="mt-1 text-xs text-[#475569]">
                Prompts below reflect your recorded transactions and bills — helpful starting points for review, never judgment.
              </p>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {data.spending_review_flags.map((flag) => (
                <div key={flag.id} className="card-subtle space-y-2 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <h4 className="text-sm font-bold text-[#0F172A]">{flag.title}</h4>
                    {flag.is_sample && (
                      <span className="rounded-full bg-[#FFFFFF] px-2 py-0.5 text-[10px] font-semibold text-[#64748B] ring-1 ring-[#E2E8F0]">
                        Sample
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#334155]">
                    <strong className="text-[#0F172A]">Why relevant:</strong> {flag.why_relevant}
                  </p>
                  <p className="text-xs text-[#334155]">
                    <strong className="text-[#0F172A]">Trade-off:</strong> {flag.possible_benefit_or_cost}
                  </p>
                  <p className="text-xs text-[#64748B]">
                    <strong className="text-[#475569]">Missing details:</strong> {flag.missing_details.join(', ')}
                  </p>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-2 text-[11px] text-[#64748B]">
                    <span>{flag.notice}</span>
                    <span>Checked: {flag.last_checked_at}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* General Savings Strategies & Product Comparison */}
          <div className="card-surface space-y-4 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-[#0F172A]">General Savings Strategies &amp; Containers</h3>
                <p className="mt-0.5 text-xs text-[#475569]">{data.ranking_transparency.scope}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowRankingDetails((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#4F46E5] hover:underline"
              >
                {showRankingDetails ? 'Hide ranking formula' : 'Show ranking formula'}
                {showRankingDetails ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>
            </div>

            {showRankingDetails && (
              <div className="card-subtle p-3 text-xs text-[#475569]">
                <strong>Transparency Formula:</strong> <code>{data.ranking_transparency.formula}</code> —{' '}
                {data.ranking_transparency.note}
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {data.general_savings_strategies.map((s) => (
                <div key={s.id} className="rounded-xl border border-[#E2E8F0] p-4 space-y-1.5">
                  <h4 className="text-sm font-bold text-[#0F172A]">{s.title}</h4>
                  <p className="text-xs text-[#334155]">{s.why_relevant}</p>
                  <p className="text-xs text-[#475569]">
                    <strong className="text-[#0F172A]">Benefit / Cost:</strong> {s.possible_benefit_or_cost}
                  </p>
                  <a
                    href={s.official_source_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#4F46E5] underline"
                  >
                    Official Source <ExternalLink className="h-3 w-3" /> (Checked: {s.last_checked_at})
                  </a>
                </div>
              ))}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] uppercase text-[#64748B]">
                    <th className="py-2 pr-3">Savings Container</th>
                    <th className="py-2 pr-3">Typical Use &amp; Liquidity</th>
                    <th className="py-2 pr-3">Rate Status</th>
                    <th className="py-2 pr-3">Fit Score</th>
                    <th className="py-2">Official Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {data.savings_products_comparison.map((p) => (
                    <tr key={p.name}>
                      <td className="py-3 pr-3 font-semibold text-[#0F172A]">{p.name}</td>
                      <td className="py-3 pr-3 text-[#475569]">
                        <p className="text-[#0F172A]">{p.typical_use}</p>
                        <p className="text-[#64748B]">{p.liquidity}</p>
                      </td>
                      <td className="py-3 pr-3 text-[#475569]">{p.rate_status}</td>
                      <td className="py-3 pr-3 font-bold tabular-nums text-[#059669]">{p.weighted_fit_score} / 10</td>
                      <td className="py-3">
                        <a
                          href={p.official_source_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-semibold text-[#4F46E5] underline"
                        >
                          Source <ExternalLink className="h-3 w-3" />
                        </a>
                        <p className="text-[10px] text-[#64748B]">Checked: {p.last_checked_at}</p>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Benefits & Government Schemes Finder */}
          <div className="card-surface space-y-5 p-5">
            <div className="flex items-start gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#ECFDF5] text-[#059669]">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-[#0F172A]">Official Benefits &amp; Government Schemes Finder</h3>
                <p className="text-xs text-[#475569]">
                  Optional household criteria narrow down relevant schemes. Verify final eligibility directly on myScheme, India Post, or NHA portals.
                </p>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                fetchBenefits();
              }}
              className="card-subtle grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-6"
            >
              <div>
                <label className="mb-1 block text-xs font-medium text-[#0F172A]">State / UT</label>
                <input
                  className="input-field"
                  placeholder="e.g. Karnataka"
                  value={stateName}
                  onChange={(e) => setStateName(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#0F172A]">Annual Income (INR)</label>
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
                <label className="mb-1 block text-xs font-medium text-[#0F172A]">Senior Citizen (60+)?</label>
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
                <label className="mb-1 block text-xs font-medium text-[#0F172A]">Girl Child &lt; 10 yrs?</label>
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
                <label className="mb-1 block text-xs font-medium text-[#0F172A]">Ration / BPL Card?</label>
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
                <button type="submit" className="btn-indigo inline-flex w-full items-center justify-center gap-1.5 py-2 text-xs">
                  <Search className="h-3.5 w-3.5" />
                  Check Criteria
                </button>
              </div>
            </form>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {data.schemes.map((scheme) => {
                const badge = MATCH_BADGE[scheme.match_status] || MATCH_BADGE.needs_more_details;
                return (
                  <div key={scheme.id} className="rounded-xl border border-[#E2E8F0] p-4 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-bold text-[#0F172A]">{scheme.title}</h4>
                        <p className="text-xs text-[#64748B]">{scheme.authority}</p>
                      </div>
                      <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </div>
                    <p className="text-xs text-[#334155]">
                      <strong className="text-[#0F172A]">Why relevant:</strong> {scheme.why_relevant}
                    </p>
                    <p className="text-xs text-[#334155]">
                      <strong className="text-[#0F172A]">Terms / Benefit:</strong> {scheme.possible_benefit_or_cost}
                    </p>
                    {scheme.missing_eligibility_details.length > 0 && (
                      <p className="text-xs text-[#475569]">
                        <strong className="text-[#0F172A]">Verify criteria:</strong> {scheme.missing_eligibility_details.join(' ')}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-2 text-xs">
                      <a
                        href={scheme.official_source_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-[#4F46E5] underline"
                      >
                        Official Portal <ExternalLink className="h-3 w-3" />
                      </a>
                      <span className="text-[11px] text-[#64748B]">Checked: {scheme.last_checked_at}</span>
                    </div>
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
