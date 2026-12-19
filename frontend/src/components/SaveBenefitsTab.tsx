import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatInr } from '../lib/format';
import type { SaveAndBenefitsResponse } from '../types/finance';

interface SaveBenefitsTabProps {
  householdId: string;
}

type DiscoverySection = 'all' | 'schemes' | 'spending' | 'savings';
type MatchFilter = 'all' | 'may_qualify' | 'needs_more_details' | 'likely_does_not_match';
type TopicFilter = 'all' | 'seniors' | 'girl_child' | 'health' | 'welfare';

const MATCH_META: Record<
  SaveAndBenefitsResponse['schemes'][number]['match_status'],
  { shortLabel: string; badgeClass: string; borderClass: string }
> = {
  may_qualify: {
    shortLabel: 'May Qualify',
    badgeClass: 'border border-[#16C79A]/30 bg-[#16C79A]/15 text-[#16C79A]',
    borderClass: 'border-[#24372E]',
  },
  needs_more_details: {
    shortLabel: 'More Info Needed',
    badgeClass: 'border border-[#D9B66F]/30 bg-[#D9B66F]/15 text-[#D9B66F]',
    borderClass: 'border-[#24372E]',
  },
  likely_does_not_match: {
    shortLabel: 'Unlikely',
    badgeClass: 'border border-[#24372E] bg-[#172720] text-[#91A49A]',
    borderClass: 'border-[#1D2E26]',
  },
};

const SCHEME_TOPIC_MAP: Record<string, TopicFilter> = {
  'scheme-scss': 'seniors',
  'scheme-ssy': 'girl_child',
  'scheme-pmjay': 'health',
  'scheme-myscheme': 'welfare',
};

const GLOSSARY_TERMS: Array<{ term: string; meaning: string }> = [
  {
    term: 'KYC (Know Your Customer)',
    meaning: 'Standard identity and address check at a bank or post office using Aadhaar, PAN, or passport.',
  },
  {
    term: 'SECC / Ration / BPL Card',
    meaning: 'Official household lists or food-security cards used by welfare portals to verify eligibility.',
  },
  {
    term: 'Empaneled Hospital',
    meaning: 'A hospital approved under Ayushman Bharat PM-JAY where eligible families can receive cashless care.',
  },
  {
    term: 'EEE Tax Status',
    meaning: 'Exempt-Exempt-Exempt under applicable Indian tax rules: deposit, interest, and maturity may be tax-exempt subject to limits.',
  },
  {
    term: 'Lock-in Period',
    meaning: 'Minimum holding period before free withdrawal; early withdrawal may carry lower interest or a penalty.',
  },
];

function inferSchemeTopic(scheme: SaveAndBenefitsResponse['schemes'][number]): TopicFilter {
  if (SCHEME_TOPIC_MAP[scheme.id]) {
    return SCHEME_TOPIC_MAP[scheme.id];
  }
  const text = `${scheme.title} ${scheme.why_relevant}`.toLowerCase();
  if (text.includes('senior') || text.includes('pension')) return 'seniors';
  if (text.includes('girl') || text.includes('sukanya')) return 'girl_child';
  if (text.includes('health') || text.includes('hospital') || text.includes('ayushman')) return 'health';
  return 'welfare';
}

export const SaveBenefitsTab: React.FC<SaveBenefitsTabProps> = ({ householdId }) => {
  const [data, setData] = useState<SaveAndBenefitsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [activeSection, setActiveSection] = useState<DiscoverySection>('all');
  const [showGlossary, setShowGlossary] = useState(false);
  const [showRankingDetails, setShowRankingDetails] = useState(false);
  const [showStrategies, setShowStrategies] = useState(false);
  const [showEligibilityForm, setShowEligibilityForm] = useState(false);
  const [showAllSuggestions, setShowAllSuggestions] = useState(false);
  const [expandedSuggestionIds, setExpandedSuggestionIds] = useState<Record<string, boolean>>({});
  const [expandedSchemeIds, setExpandedSchemeIds] = useState<Record<string, boolean>>({});

  const [annualIncome, setAnnualIncome] = useState('');
  const [stateName, setStateName] = useState('');
  const [hasGirlChild, setHasGirlChild] = useState<'unknown' | 'yes' | 'no'>('unknown');
  const [hasSenior, setHasSenior] = useState<'unknown' | 'yes' | 'no'>('unknown');
  const [hasRationCard, setHasRationCard] = useState<'unknown' | 'yes' | 'no'>('unknown');

  const [schemeSearch, setSchemeSearch] = useState('');
  const [matchFilter, setMatchFilter] = useState<MatchFilter>('all');
  const [topicFilter, setTopicFilter] = useState<TopicFilter>('all');

  const fetchBenefits = async (overrideBlank = false) => {
    setLoading(true);
    setError(null);
    try {
      const payload = overrideBlank
        ? {}
        : {
            annual_household_income_inr: annualIncome ? Number(annualIncome) : undefined,
            state_name: stateName.trim() || undefined,
            has_girl_child_under_10: hasGirlChild === 'unknown' ? undefined : hasGirlChild === 'yes',
            has_senior_citizen_60_plus: hasSenior === 'unknown' ? undefined : hasSenior === 'yes',
            has_ration_or_bpl_card: hasRationCard === 'unknown' ? undefined : hasRationCard === 'yes',
          };
      const res = await api.getSaveAndBenefits(householdId, payload);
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

  const hasCriteriaAnswers =
    Boolean(stateName.trim()) ||
    Boolean(annualIncome.trim()) ||
    hasSenior !== 'unknown' ||
    hasGirlChild !== 'unknown' ||
    hasRationCard !== 'unknown';

  const handleResetCriteria = () => {
    setStateName('');
    setAnnualIncome('');
    setHasSenior('unknown');
    setHasGirlChild('unknown');
    setHasRationCard('unknown');
    fetchBenefits(true);
  };

  const schemeCounts = useMemo(() => {
    const all = data?.schemes || [];
    return {
      total: all.length,
      mayQualify: all.filter((s) => s.match_status === 'may_qualify').length,
      needsInfo: all.filter((s) => s.match_status === 'needs_more_details').length,
      unlikely: all.filter((s) => s.match_status === 'likely_does_not_match').length,
    };
  }, [data]);

  const filteredSchemes = useMemo(() => {
    const all = data?.schemes || [];
    return all.filter((scheme) => {
      if (matchFilter !== 'all' && scheme.match_status !== matchFilter) return false;
      if (topicFilter !== 'all' && inferSchemeTopic(scheme) !== topicFilter) return false;
      if (schemeSearch.trim()) {
        const q = schemeSearch.trim().toLowerCase();
        const haystack = [
          scheme.title,
          scheme.authority,
          scheme.why_relevant,
          scheme.possible_benefit_or_cost,
          ...scheme.missing_eligibility_details,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [data, matchFilter, topicFilter, schemeSearch]);

  const hasSchemeFilters = matchFilter !== 'all' || topicFilter !== 'all' || schemeSearch.trim().length > 0;

  const resetSchemeFilters = () => {
    setMatchFilter('all');
    setTopicFilter('all');
    setSchemeSearch('');
  };

  if (loading && !data) {
    return (
      <div className="card-surface p-8 text-center text-sm text-[#91A49A]">
        Loading savings suggestions and government benefits...
      </div>
    );
  }

  const visibleSuggestions = data
    ? showAllSuggestions
      ? data.spending_review_flags
      : data.spending_review_flags.slice(0, 3)
    : [];

  return (
    <div className="space-y-4">
      {/* 1. Header (My-ui.docx Page 4) */}
      <section aria-label="Save and benefits header" className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-[#E7F0EA] sm:text-2xl">Save &amp; Benefits</h2>
          <p className="text-xs text-[#91A49A]">
            Priority saving ideas, account options, and government schemes in one view.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowGlossary((v) => !v)}
          aria-expanded={showGlossary}
          className="btn-secondary inline-flex shrink-0 items-center gap-1.5 px-3 py-1.5 text-xs"
        >
          <BookOpen className="h-3.5 w-3.5 text-[#16C79A]" aria-hidden="true" />
          <span>{showGlossary ? 'Hide terms' : 'Terms'}</span>
        </button>
      </section>

      {showGlossary && (
        <section aria-label="Terms guide" className="card-surface grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
          {GLOSSARY_TERMS.map((item) => (
            <div key={item.term} className="card-subtle p-3">
              <p className="text-xs font-semibold text-[#16C79A]">{item.term}</p>
              <p className="mt-1 text-xs text-[#91A49A]">{item.meaning}</p>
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

      {data && (
        <>
          {/* 2. Dark 4-Column Summary Metric Cards */}
          <section aria-label="Household monthly savings summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="card-surface p-4">
              <p className="text-[11px] font-medium text-[#91A49A]">Confirmed Income</p>
              <p className="mt-1 text-xl font-bold tabular-nums text-[#16C79A]">
                {formatInr(data.household_monthly_savings_summary.confirmed_income)}
              </p>
            </div>

            <div className="card-surface p-4">
              <p className="text-[11px] font-medium text-[#91A49A]">Recorded Expenses</p>
              <p className="mt-1 text-xl font-bold tabular-nums text-[#E47777]">
                {formatInr(data.household_monthly_savings_summary.recorded_expenses)}
              </p>
            </div>

            <div className="card-surface p-4">
              <p className="text-[11px] font-medium text-[#91A49A]">Monthly Commitments</p>
              <p className="mt-1 text-xl font-bold tabular-nums text-[#E7F0EA]">
                {formatInr(data.household_monthly_savings_summary.total_commitments)}
              </p>
            </div>

            <div className="card-surface p-4">
              <p className="text-[11px] font-medium text-[#91A49A]">Est. Monthly Surplus</p>
              <p
                className={`mt-1 text-xl font-bold tabular-nums ${
                  data.household_monthly_savings_summary.estimated_monthly_surplus < 0
                    ? 'text-[#E47777]'
                    : 'text-[#16C79A]'
                }`}
              >
                {formatInr(data.household_monthly_savings_summary.estimated_monthly_surplus)}
              </p>
            </div>
          </section>

          {/* 3. Section Filter Pills */}
          <div
            role="tablist"
            aria-label="Save and benefits sections"
            className="inline-flex max-w-full flex-wrap gap-1 rounded-lg border border-[#24372E] bg-[#121E19] p-1"
          >
            {(
              [
                ['all', 'All'],
                ['spending', `Suggestions (${data.spending_review_flags.length})`],
                ['savings', `Savings Options (${data.savings_products_comparison.length})`],
                ['schemes', `Benefits (${schemeCounts.total})`],
              ] as const
            ).map(([key, label]) => {
              const active = activeSection === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveSection(key)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    active ? 'bg-[#142921] text-[#16C79A]' : 'text-[#91A49A] hover:text-[#E7F0EA]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* 4. Priority Savings Suggestions */}
          {(activeSection === 'all' || activeSection === 'spending') && (
            <section aria-label="Savings suggestions" className="card-surface space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#E7F0EA]">Priority Savings Suggestions</h3>
                  <p className="text-[11px] text-[#66796F]">Short prompts based on your household records</p>
                </div>
                {data.spending_review_flags.length > 3 && (
                  <button
                    type="button"
                    onClick={() => setShowAllSuggestions((v) => !v)}
                    className="text-xs font-semibold text-[#16C79A] hover:underline"
                  >
                    {showAllSuggestions ? 'Show top 3' : `View all ${data.spending_review_flags.length} suggestions`}
                  </button>
                )}
              </div>

              {data.spending_review_flags.length === 0 ? (
                <p className="text-xs text-[#66796F]">No spending flags detected right now.</p>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  {visibleSuggestions.map((flag) => {
                    const isOpen = Boolean(expandedSuggestionIds[flag.id]);
                    return (
                      <article key={flag.id} className="card-subtle flex flex-col justify-between space-y-2.5 p-4">
                        <div className="space-y-1.5">
                          <span className="inline-block rounded border border-[#24372E] bg-[#121E19] px-2 py-0.5 text-[10px] font-medium text-[#D9B66F]">
                            Spending review
                          </span>
                          <h4 className="text-xs font-semibold text-[#E7F0EA]">{flag.title}</h4>
                          <p className="text-xs leading-relaxed text-[#91A49A]">{flag.why_relevant}</p>
                          <p className="text-xs font-medium text-[#16C79A]">{flag.possible_benefit_or_cost}</p>
                          {isOpen && flag.missing_details.length > 0 && (
                            <p className="border-t border-[#24372E] pt-1.5 text-xs text-[#91A49A]">
                              <strong className="text-[#E7F0EA]">Check first:</strong> {flag.missing_details.join(', ')}
                            </p>
                          )}
                        </div>
                        {flag.missing_details.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setExpandedSuggestionIds((prev) => ({ ...prev, [flag.id]: !isOpen }))}
                            className="self-start text-xs font-semibold text-[#16C79A] hover:underline"
                          >
                            {isOpen ? 'Hide details' : 'View details >'}
                          </button>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* 5. Savings Options Structured Table (My-ui.docx Page 4 order) */}
          {(activeSection === 'all' || activeSection === 'savings') && (
            <section aria-label="Savings options" className="card-surface space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#24372E] pb-3">
                <div>
                  <h3 className="text-sm font-semibold text-[#E7F0EA]">Savings Options</h3>
                  <p className="text-[11px] text-[#66796F]">Compare everyday savings accounts and fixed-term deposits at a glance</p>
                </div>
                <div className="flex flex-wrap gap-3 text-xs">
                  <button
                    type="button"
                    aria-expanded={showStrategies}
                    onClick={() => setShowStrategies((v) => !v)}
                    className="font-semibold text-[#16C79A] hover:underline"
                  >
                    {showStrategies ? 'Hide tips' : 'Savings tips'}
                  </button>
                  <button
                    type="button"
                    aria-expanded={showRankingDetails}
                    onClick={() => setShowRankingDetails((v) => !v)}
                    className="font-semibold text-[#91A49A] hover:text-[#E7F0EA]"
                  >
                    {showRankingDetails ? 'Hide scoring' : 'How options are compared'}
                  </button>
                </div>
              </div>

              {showRankingDetails && (
                <p className="rounded-lg border border-[#24372E] bg-[#172720] p-3 text-xs text-[#91A49A]">
                  <strong className="text-[#E7F0EA]">Formula:</strong> {data.ranking_transparency.formula} —{' '}
                  {data.ranking_transparency.note}
                </p>
              )}

              {showStrategies && (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {data.general_savings_strategies.map((s) => (
                    <div key={s.id} className="card-subtle space-y-1 p-3.5 text-xs">
                      <p className="font-semibold text-[#E7F0EA]">{s.title}</p>
                      <p className="text-[#91A49A]">{s.why_relevant}</p>
                      <a
                        href={s.official_source_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-[#16C79A] hover:underline"
                      >
                        <span>Official source</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    </div>
                  ))}
                </div>
              )}

              <div className="hidden overflow-x-auto md:block">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#24372E] text-[10px] uppercase tracking-wider text-[#66796F]">
                      <th className="py-2 pr-3 font-medium">Option</th>
                      <th className="py-2 pr-3 font-medium">Best Suited For</th>
                      <th className="py-2 pr-3 font-medium">Access to Money</th>
                      <th className="py-2 pr-3 font-medium">Safeguard &amp; Risk</th>
                      <th className="py-2 pr-3 font-medium">Fit</th>
                      <th className="py-2 font-medium">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1D2E26]">
                    {data.savings_products_comparison.map((p) => (
                      <tr key={p.name} className="align-top hover:bg-[#172720]/60">
                        <td className="py-2.5 pr-3 font-semibold text-[#E7F0EA]">{p.name}</td>
                        <td className="py-2.5 pr-3 text-[#91A49A]">{p.typical_use}</td>
                        <td className="py-2.5 pr-3 text-[#91A49A]">{p.liquidity}</td>
                        <td className="py-2.5 pr-3 text-[#66796F]">{p.risk_and_safeguard}</td>
                        <td className="whitespace-nowrap py-2.5 pr-3 font-bold tabular-nums text-[#16C79A]">
                          {p.weighted_fit_score}/10
                        </td>
                        <td className="whitespace-nowrap py-2.5">
                          <a
                            href={p.official_source_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded border border-[#24372E] bg-[#172720] px-2 py-0.5 font-medium text-[#16C79A] hover:border-[#16C79A]/50"
                          >
                            <span>View details</span>
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <ul className="space-y-3 md:hidden">
                {data.savings_products_comparison.map((p) => (
                  <li key={p.name} className="card-subtle space-y-1.5 p-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#E7F0EA]">{p.name}</span>
                      <span className="font-bold tabular-nums text-[#16C79A]">{p.weighted_fit_score}/10</span>
                    </div>
                    <p className="text-[#91A49A]">{p.typical_use} · {p.liquidity}</p>
                    <p className="text-[#66796F]">{p.risk_and_safeguard}</p>
                    <a
                      href={p.official_source_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-[#16C79A] hover:underline"
                    >
                      <span>Official source</span>
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* 6. Government Benefits (My-ui.docx Page 4 stacked rows) */}
          {(activeSection === 'all' || activeSection === 'schemes') && (
            <section aria-label="Government benefits" className="card-surface space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#24372E] pb-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div>
                    <h3 className="text-sm font-semibold text-[#E7F0EA]">Government Benefits</h3>
                    <p className="text-[11px] text-[#66796F]">
                      Preliminary screening only. Always verify official eligibility on government portals.
                    </p>
                  </div>
                  <span className="rounded border border-[#16C79A]/30 bg-[#16C79A]/15 px-2 py-0.5 text-[11px] font-semibold text-[#16C79A]">
                    {schemeCounts.mayQualify} May Qualify
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setShowEligibilityForm((v) => !v)}
                  className="btn-secondary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs text-[#16C79A]"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{showEligibilityForm ? 'Hide eligibility filter' : 'Refine eligibility'}</span>
                </button>
              </div>

              {showEligibilityForm && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    fetchBenefits(false);
                  }}
                  className="card-subtle space-y-3 p-4"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#E7F0EA]">Household Eligibility Details</span>
                    {hasCriteriaAnswers && (
                      <button
                        type="button"
                        onClick={handleResetCriteria}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#16C79A] hover:underline"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        <span>Clear</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
                    <div>
                      <label htmlFor="scheme-state" className="mb-1 block text-xs text-[#91A49A]">
                        State / UT
                      </label>
                      <input
                        id="scheme-state"
                        className="input-field"
                        placeholder="e.g. Karnataka"
                        value={stateName}
                        onChange={(e) => setStateName(e.target.value)}
                      />
                    </div>
                    <div>
                      <label htmlFor="scheme-income" className="mb-1 block text-xs text-[#91A49A]">
                        Yearly Income (INR)
                      </label>
                      <input
                        id="scheme-income"
                        type="number"
                        min="0"
                        className="input-field"
                        placeholder="Optional"
                        value={annualIncome}
                        onChange={(e) => setAnnualIncome(e.target.value)}
                      />
                    </div>
                    <div>
                      <label htmlFor="scheme-senior" className="mb-1 block text-xs text-[#91A49A]">
                        Senior (60+)?
                      </label>
                      <select
                        id="scheme-senior"
                        className="input-field"
                        value={hasSenior}
                        onChange={(e) => setHasSenior(e.target.value as 'unknown' | 'yes' | 'no')}
                      >
                        <option value="unknown">Unsure</option>
                        <option value="yes">Yes</option>
                        <option value="no">No</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="scheme-girl" className="mb-1 block text-xs text-[#91A49A]">
                        Girl Child (&lt;10)?
                      </label>
                      <select
                        id="scheme-girl"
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
                      <label htmlFor="scheme-ration" className="mb-1 block text-xs text-[#91A49A]">
                        Ration / BPL?
                      </label>
                      <select
                        id="scheme-ration"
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
                      <button type="submit" disabled={loading} className="btn-primary w-full px-3 py-2 text-xs">
                        {loading ? 'Checking...' : 'Update Matches'}
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {/* Search + Compact Filters */}
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="relative flex-1 sm:max-w-xs">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#66796F]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    aria-label="Search government schemes"
                    placeholder="Search benefits..."
                    className="input-field !pl-9"
                    value={schemeSearch}
                    onChange={(e) => setSchemeSearch(e.target.value)}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filter schemes by match status"
                    className="input-field w-40"
                    value={matchFilter}
                    onChange={(e) => setMatchFilter(e.target.value as MatchFilter)}
                  >
                    <option value="all">All ({schemeCounts.total})</option>
                    <option value="may_qualify">May Qualify ({schemeCounts.mayQualify})</option>
                    <option value="needs_more_details">Needs Info ({schemeCounts.needsInfo})</option>
                    <option value="likely_does_not_match">Unlikely ({schemeCounts.unlikely})</option>
                  </select>

                  <select
                    aria-label="Filter schemes by topic"
                    className="input-field w-40"
                    value={topicFilter}
                    onChange={(e) => setTopicFilter(e.target.value as TopicFilter)}
                  >
                    <option value="all">All Topics</option>
                    <option value="seniors">Senior Citizens</option>
                    <option value="girl_child">Girl Child</option>
                    <option value="health">Healthcare</option>
                    <option value="welfare">Welfare</option>
                  </select>

                  {hasSchemeFilters && (
                    <button type="button" onClick={resetSchemeFilters} className="btn-secondary px-3 py-2 text-xs">
                      Reset
                    </button>
                  )}
                </div>
              </div>

              {filteredSchemes.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#66796F]">No schemes match these filters.</p>
              ) : (
                <div className="space-y-2.5">
                  {filteredSchemes.map((scheme) => {
                    const meta = MATCH_META[scheme.match_status] || MATCH_META.needs_more_details;
                    const detailsOpen = Boolean(expandedSchemeIds[scheme.id]);
                    return (
                      <article
                        key={scheme.id}
                        className={`rounded-lg border bg-[#172720] p-4 ${meta.borderClass}`}
                      >
                        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="text-sm font-semibold text-[#E7F0EA]">{scheme.title}</h4>
                              <span className={`rounded px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}>
                                {meta.shortLabel}
                              </span>
                            </div>
                            <p className="text-xs text-[#91A49A]">{scheme.possible_benefit_or_cost}</p>
                            <p className="text-[11px] text-[#66796F]">{scheme.authority}</p>
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            <button
                              type="button"
                              aria-expanded={detailsOpen}
                              onClick={() =>
                                setExpandedSchemeIds((prev) => ({ ...prev, [scheme.id]: !detailsOpen }))
                              }
                              className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs"
                            >
                              <span>{detailsOpen ? 'Hide details' : 'View details'}</span>
                              {detailsOpen ? (
                                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                              )}
                            </button>

                            <a
                              href={scheme.official_source_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded-lg border border-[#16C79A]/35 bg-[#121E19] px-2.5 py-1.5 text-xs font-semibold text-[#16C79A] hover:bg-[#142921]"
                            >
                              <span>Official portal</span>
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </a>
                          </div>
                        </div>

                        {detailsOpen && (
                          <div className="mt-3 space-y-2 border-t border-[#24372E] pt-3 text-xs text-[#91A49A]">
                            <p>{scheme.why_relevant}</p>
                            {scheme.missing_eligibility_details.length > 0 && (
                              <ul className="list-disc space-y-0.5 pl-4 text-[#E7F0EA]">
                                {scheme.missing_eligibility_details.map((detail, idx) => (
                                  <li key={`${scheme.id}-cond-${idx}`}>{detail}</li>
                                ))}
                              </ul>
                            )}
                            <p className="text-[11px] text-[#66796F]">
                              {scheme.disclaimer} · Checked {scheme.last_checked_at}
                            </p>
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
};
