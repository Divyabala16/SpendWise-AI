import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  HelpCircle,
  Info,
  PiggyBank,
  RotateCcw,
  Search,
  ShieldCheck,
  Wallet,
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
  { label: string; shortLabel: string; badgeClass: string; borderClass: string }
> = {
  may_qualify: {
    label: 'Preliminary match: May qualify (verify officially)',
    shortLabel: 'May Qualify',
    badgeClass: 'border-[#0F7A55]/30 bg-[#0F7A55]/10 text-[#0F7A55]',
    borderClass: 'border-[#0F7A55]/40',
  },
  needs_more_details: {
    label: 'Needs more details to check',
    shortLabel: 'Needs More Info',
    badgeClass: 'border-[#0B1F3A]/25 bg-[#F7F9FC] text-[#0B1F3A]',
    borderClass: 'border-[#DCE3EE]',
  },
  likely_does_not_match: {
    label: 'Unlikely match based on your answers',
    shortLabel: 'Unlikely Match',
    badgeClass: 'border-[#DCE3EE] bg-[#FFFFFF] text-[#42546D]',
    borderClass: 'border-[#DCE3EE]',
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
    meaning: 'Official household lists or state food-security cards used by welfare portals to check low-income eligibility.',
  },
  {
    term: 'Empaneled Hospital',
    meaning: 'A hospital approved under Ayushman Bharat PM-JAY where eligible families can receive cashless treatment.',
  },
  {
    term: 'EEE Tax Status',
    meaning: 'Exempt-Exempt-Exempt under applicable Indian tax rules: deposit deduction, yearly interest, and final payout can all be tax-exempt subject to limits.',
  },
  {
    term: 'Lock-in & Premature Closure',
    meaning: 'A minimum holding period before taking money out freely; closing early can reduce interest or carry a small penalty.',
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

  // View navigation & educational toggles
  const [activeSection, setActiveSection] = useState<DiscoverySection>('all');
  const [showGlossary, setShowGlossary] = useState(false);
  const [showRankingDetails, setShowRankingDetails] = useState(false);

  // Optional household screening criteria (API-backed)
  const [annualIncome, setAnnualIncome] = useState('');
  const [stateName, setStateName] = useState('');
  const [hasGirlChild, setHasGirlChild] = useState<'unknown' | 'yes' | 'no'>('unknown');
  const [hasSenior, setHasSenior] = useState<'unknown' | 'yes' | 'no'>('unknown');
  const [hasRationCard, setHasRationCard] = useState<'unknown' | 'yes' | 'no'>('unknown');

  // Client-side intuitive scheme discovery filters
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

  const hasSchemeFilters =
    matchFilter !== 'all' || topicFilter !== 'all' || schemeSearch.trim().length > 0;

  const resetSchemeFilters = () => {
    setMatchFilter('all');
    setTopicFilter('all');
    setSchemeSearch('');
  };

  if (loading && !data) {
    return (
      <div className="card-surface p-8 text-center text-sm text-[#42546D]">
        Loading household savings ideas and official scheme checks...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 1. Header & Plain-Language Overview */}
      <section aria-label="Save and benefits header" className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="min-w-0 space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#0F7A55]">
            Official Benefits &amp; Smart Savings
          </p>
          <h2 className="text-2xl font-bold text-[#0B1F3A]">Save Money &amp; Explore Government Schemes</h2>
          <p className="max-w-2xl text-sm text-[#42546D] sm:text-base">
            See which Indian government schemes may match your household, review ways to trim everyday costs, and compare safe savings options.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowGlossary((v) => !v)}
          aria-expanded={showGlossary}
          className="btn-secondary inline-flex shrink-0 items-center justify-center gap-2 px-4 py-2.5 text-sm"
        >
          <BookOpen className="h-4 w-4 text-[#0B1F3A]" aria-hidden="true" />
          <span>{showGlossary ? 'Hide Plain-English Guide' : 'Plain-English Terms Guide'}</span>
        </button>
      </section>

      {/* Optional Plain-English Terminology Accordion */}
      {showGlossary && (
        <section aria-label="Plain-English terminology guide" className="card-surface p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#0B1F3A]">Common Government &amp; Banking Terms Explained</h3>
            <span className="text-xs text-[#42546D]">Quick reference</span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {GLOSSARY_TERMS.map((item) => (
              <div key={item.term} className="card-subtle p-3.5">
                <p className="text-xs font-bold text-[#0B1F3A]">{item.term}</p>
                <p className="mt-1 text-xs leading-relaxed text-[#42546D]">{item.meaning}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-[#B91C1C] bg-[#FEF2F2] px-4 py-3 text-sm text-[#B91C1C]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {data && (
        <>
          {/* 2. Monthly Money Snapshot (4 clean cards) */}
          <section aria-label="Household monthly savings summary" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="card-surface p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#42546D]">Confirmed Income</p>
              <p className="mt-1.5 text-xl font-bold tabular-nums text-[#0F7A55]">
                {formatInr(data.household_monthly_savings_summary.confirmed_income)}
              </p>
              <p className="mt-1 text-xs text-[#42546D]">Monthly money coming in</p>
            </div>

            <div className="card-surface p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#42546D]">Recorded Expenses</p>
              <p className="mt-1.5 text-xl font-bold tabular-nums text-[#0B1F3A]">
                {formatInr(data.household_monthly_savings_summary.recorded_expenses)}
              </p>
              <p className="mt-1 text-xs text-[#42546D]">Everyday household spending</p>
            </div>

            <div className="card-surface p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#42546D]">Monthly Commitments</p>
              <p className="mt-1.5 text-xl font-bold tabular-nums text-[#0B1F3A]">
                {formatInr(data.household_monthly_savings_summary.total_commitments)}
              </p>
              <p className="mt-1 text-xs text-[#42546D]">Loans, EMIs &amp; scheduled bills</p>
            </div>

            <div className="card-surface p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#42546D]">Estimated Surplus</p>
              <p
                className={`mt-1.5 text-xl font-bold tabular-nums ${
                  data.household_monthly_savings_summary.estimated_monthly_surplus < 0
                    ? 'text-[#B91C1C]'
                    : 'text-[#0F7A55]'
                }`}
              >
                {formatInr(data.household_monthly_savings_summary.estimated_monthly_surplus)}
              </p>
              <p className="mt-1 text-xs text-[#42546D]">Available before savings goals</p>
            </div>
          </section>

          {/* 3. Section Filter Pills (Focus on Schemes, Spending Ideas, Savings, or All) */}
          <div role="tablist" aria-label="Save and benefits sections" className="flex flex-wrap gap-2">
            {(
              [
                ['all', 'All Sections'],
                ['schemes', `Government Schemes (${schemeCounts.total})`],
                ['spending', `Lower Expenses (${data.spending_review_flags.length})`],
                ['savings', `Safe Savings Options (${data.savings_products_comparison.length})`],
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
                  className={`min-h-[44px] rounded-lg px-4 py-2 text-sm font-semibold transition ${
                    active
                      ? 'bg-[#0B1F3A] text-[#FFFFFF]'
                      : 'border border-[#DCE3EE] bg-[#FFFFFF] text-[#0B1F3A] hover:bg-[#F7F9FC]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* 4. OFFICIAL SCHEMES & BENEFITS FINDER (Primary Priority) */}
          {(activeSection === 'all' || activeSection === 'schemes') && (
            <section aria-label="Official government schemes finder" className="card-surface space-y-5 p-5 sm:p-6">
              <div className="flex flex-col justify-between gap-3 border-b border-[#DCE3EE] pb-4 sm:flex-row sm:items-start">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0F7A55]/10 text-[#0F7A55]">
                    <ShieldCheck className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-[#0B1F3A]">Official Government Schemes &amp; Benefits</h3>
                    <p className="text-sm text-[#42546D]">
                      Answer a few optional household questions to check which official schemes may apply, then verify directly on official portals.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 text-xs tabular-nums sm:shrink-0">
                  <span className="rounded-md border border-[#0F7A55]/30 bg-[#0F7A55]/10 px-2.5 py-1 font-semibold text-[#0F7A55]">
                    {schemeCounts.mayQualify} May Qualify
                  </span>
                  <span className="rounded-md border border-[#DCE3EE] bg-[#F7F9FC] px-2.5 py-1 font-semibold text-[#0B1F3A]">
                    {schemeCounts.needsInfo} Need Info
                  </span>
                </div>
              </div>

              {/* Mandatory Preliminary Check Disclaimer */}
              <div className="flex items-start gap-2.5 rounded-xl border border-[#DCE3EE] bg-[#F7F9FC] p-3.5 text-xs text-[#0B1F3A]">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#0B1F3A]" aria-hidden="true" />
                <p>
                  <strong>Preliminary screening only — not guaranteed approval:</strong> Results below only highlight schemes that may be worth checking based on the details you share. Final eligibility and approval are decided solely by the official government portal (myScheme, India Post, or NHA). Never pay third-party agents claiming guaranteed approval.
                </p>
              </div>

              {/* Step A: Optional Household Screening Form */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  fetchBenefits(false);
                }}
                className="space-y-4 rounded-xl border border-[#DCE3EE] bg-[#F7F9FC]/60 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold uppercase tracking-wide text-[#0B1F3A]">
                    Step 1: Narrow Down by Your Household Details (Optional)
                  </p>
                  {hasCriteriaAnswers && (
                    <button
                      type="button"
                      onClick={handleResetCriteria}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-[#0B1F3A] hover:text-[#0F7A55]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Clear Answers</span>
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
                  <div>
                    <label htmlFor="scheme-state" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                      State or UT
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
                    <label htmlFor="scheme-income" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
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
                    <label htmlFor="scheme-senior" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                      Senior (Age 60+)?
                    </label>
                    <select
                      id="scheme-senior"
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
                    <label htmlFor="scheme-girl" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                      Girl Child Under 10?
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
                    <label htmlFor="scheme-ration" className="mb-1 block text-xs font-semibold text-[#0B1F3A]">
                      Ration / BPL Card?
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
                    <button
                      type="submit"
                      disabled={loading}
                      className="btn-primary inline-flex w-full items-center justify-center gap-1.5 px-4 py-2 text-xs"
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      <span>{loading ? 'Checking...' : 'Check Schemes'}</span>
                    </button>
                  </div>
                </div>
              </form>

              {/* Step B: Instant Keyword Search, Status Pills & Topic Filter */}
              <div className="space-y-3">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                  <div className="relative flex-1 lg:max-w-md">
                    <Search
                      className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#42546D]"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      aria-label="Search government schemes"
                      placeholder="Search scheme name, authority, or benefit..."
                      className="input-field !pl-10"
                      value={schemeSearch}
                      onChange={(e) => setSchemeSearch(e.target.value)}
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="Filter schemes by match status"
                      className="input-field w-full sm:w-48"
                      value={matchFilter}
                      onChange={(e) => setMatchFilter(e.target.value as MatchFilter)}
                    >
                      <option value="all">All Statuses ({schemeCounts.total})</option>
                      <option value="may_qualify">May Qualify ({schemeCounts.mayQualify})</option>
                      <option value="needs_more_details">Needs More Info ({schemeCounts.needsInfo})</option>
                      <option value="likely_does_not_match">Unlikely Match ({schemeCounts.unlikely})</option>
                    </select>

                    {hasSchemeFilters && (
                      <button
                        type="button"
                        onClick={resetSchemeFilters}
                        className="btn-secondary inline-flex items-center gap-1.5 px-3 py-2 text-xs"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Reset</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Topic Discovery Chips */}
                <div className="flex flex-wrap gap-2" role="group" aria-label="Filter schemes by topic">
                  {(
                    [
                      ['all', 'All Topics'],
                      ['seniors', 'Senior Citizens'],
                      ['girl_child', 'Girl Child & Education'],
                      ['health', 'Healthcare Cover'],
                      ['welfare', 'State & Central Welfare'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={topicFilter === key}
                      onClick={() => setTopicFilter(key)}
                      className={`min-h-[36px] rounded-full border px-3.5 py-1 text-xs font-semibold transition ${
                        topicFilter === key
                          ? 'border-[#0F7A55] bg-[#0F7A55] text-[#FFFFFF]'
                          : 'border-[#DCE3EE] bg-[#FFFFFF] text-[#42546D] hover:text-[#0B1F3A]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Scheme Results Grid */}
              {filteredSchemes.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#DCE3EE] bg-[#F7F9FC] p-8 text-center">
                  <p className="text-sm font-semibold text-[#0B1F3A]">No schemes match these filters.</p>
                  <p className="mt-1 text-xs text-[#42546D]">
                    Clear your search or topic filter to inspect all official portals.
                  </p>
                  {hasSchemeFilters && (
                    <button type="button" onClick={resetSchemeFilters} className="btn-secondary mt-3 px-4 py-2 text-xs">
                      Show All Schemes
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {filteredSchemes.map((scheme) => {
                    const meta = MATCH_META[scheme.match_status] || MATCH_META.needs_more_details;
                    return (
                      <article
                        key={scheme.id}
                        className={`flex flex-col justify-between space-y-4 rounded-xl border bg-[#FFFFFF] p-5 ${meta.borderClass}`}
                      >
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <h4 className="text-base font-bold text-[#0B1F3A]">{scheme.title}</h4>
                              <p className="mt-0.5 text-xs font-medium text-[#42546D]">{scheme.authority}</p>
                            </div>
                            <span
                              className={`shrink-0 rounded-md border px-2.5 py-1 text-[11px] font-semibold ${meta.badgeClass}`}
                            >
                              {meta.shortLabel}
                            </span>
                          </div>

                          <div className="space-y-2 text-sm text-[#42546D]">
                            <div>
                              <p className="text-xs font-bold uppercase tracking-wide text-[#0B1F3A]">
                                What it provides &amp; key terms
                              </p>
                              <p className="mt-0.5">{scheme.possible_benefit_or_cost}</p>
                            </div>

                            <div>
                              <p className="text-xs font-bold uppercase tracking-wide text-[#0B1F3A]">
                                Who may qualify
                              </p>
                              <p className="mt-0.5">{scheme.why_relevant}</p>
                            </div>

                            {scheme.missing_eligibility_details.length > 0 && (
                              <div className="rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] p-3">
                                <p className="flex items-center gap-1.5 text-xs font-bold text-[#0B1F3A]">
                                  <HelpCircle className="h-3.5 w-3.5 text-[#0B1F3A]" aria-hidden="true" />
                                  <span>Conditions, documents &amp; details to verify officially</span>
                                </p>
                                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-[#42546D]">
                                  {scheme.missing_eligibility_details.map((detail, idx) => (
                                    <li key={`${scheme.id}-cond-${idx}`}>{detail}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="space-y-2.5 border-t border-[#DCE3EE] pt-3">
                          <p className="text-xs text-[#42546D]">{scheme.disclaimer}</p>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <a
                              href={scheme.official_source_url}
                              target="_blank"
                              rel="noreferrer"
                              className="btn-navy inline-flex items-center gap-1.5 px-4 py-2 text-xs"
                            >
                              <span>Verify &amp; Apply on Official Portal</span>
                              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                            </a>
                            <span className="text-xs text-[#42546D]">Source checked: {scheme.last_checked_at}</span>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* 5. SPENDING REVIEW PROMPTS */}
          {(activeSection === 'all' || activeSection === 'spending') && (
            <section aria-label="Areas you may want to review" className="card-surface space-y-4 p-5 sm:p-6">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0B1F3A] text-[#FFFFFF]">
                  <Wallet className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[#0B1F3A] sm:text-lg">
                    Places Where Household Spending Might Be Lowered
                  </h3>
                  <p className="text-sm text-[#42546D]">
                    Gentle observations from your recorded expenses and bills — ideas to review, never financial orders.
                  </p>
                </div>
              </div>

              {data.spending_review_flags.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[#DCE3EE] bg-[#F7F9FC] p-6 text-center text-sm text-[#42546D]">
                  No spending review flags detected for your active household ledger.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {data.spending_review_flags.map((flag) => (
                    <article key={flag.id} className="card-subtle flex flex-col justify-between space-y-3 p-4 sm:p-5">
                      <div className="space-y-2">
                        <h4 className="text-sm font-bold text-[#0B1F3A] sm:text-base">{flag.title}</h4>
                        <p className="text-xs text-[#42546D] sm:text-sm">
                          <strong className="text-[#0B1F3A]">Why it stood out:</strong> {flag.why_relevant}
                        </p>
                        <p className="text-xs text-[#42546D] sm:text-sm">
                          <strong className="text-[#0B1F3A]">Possible saving or trade-off:</strong>{' '}
                          {flag.possible_benefit_or_cost}
                        </p>
                        {flag.missing_details.length > 0 && (
                          <p className="text-xs text-[#42546D]">
                            <strong className="text-[#0B1F3A]">What to check first:</strong>{' '}
                            {flag.missing_details.join(', ')}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE3EE] pt-2.5 text-xs text-[#42546D]">
                        <span>{flag.notice}</span>
                        <span>Checked: {flag.last_checked_at}</span>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* 6. GENERAL SAVINGS OPTIONS & PRODUCT COMPARISON */}
          {(activeSection === 'all' || activeSection === 'savings') && (
            <section aria-label="Safe household savings options" className="card-surface space-y-5 p-5 sm:p-6">
              <div className="flex flex-col justify-between gap-3 border-b border-[#DCE3EE] pb-4 sm:flex-row sm:items-center">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0F7A55]/10 text-[#0F7A55]">
                    <PiggyBank className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-[#0B1F3A] sm:text-lg">
                      Safe Savings Options for Your Surplus
                    </h3>
                    <p className="text-sm text-[#42546D]">{data.ranking_transparency.scope}</p>
                  </div>
                </div>

                <button
                  type="button"
                  aria-expanded={showRankingDetails}
                  onClick={() => setShowRankingDetails((v) => !v)}
                  className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 text-xs font-semibold text-[#0B1F3A] hover:text-[#0F7A55]"
                >
                  <span>{showRankingDetails ? 'Hide scoring method' : 'How fit scores are calculated'}</span>
                  {showRankingDetails ? (
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>

              {showRankingDetails && (
                <div className="rounded-xl border border-[#DCE3EE] bg-[#F7F9FC] p-4 text-xs text-[#42546D]">
                  <strong className="text-[#0B1F3A]">Transparency Formula:</strong>{' '}
                  <code className="rounded bg-[#FFFFFF] px-1.5 py-0.5 text-[#0B1F3A]">
                    {data.ranking_transparency.formula}
                  </code>{' '}
                  — {data.ranking_transparency.note}
                </div>
              )}

              {/* Strategy Cards */}
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {data.general_savings_strategies.map((s) => (
                  <article key={s.id} className="rounded-xl border border-[#DCE3EE] bg-[#FFFFFF] p-4 space-y-2">
                    <h4 className="text-sm font-bold text-[#0B1F3A]">{s.title}</h4>
                    <p className="text-xs text-[#42546D] sm:text-sm">{s.why_relevant}</p>
                    <p className="text-xs text-[#42546D]">
                      <strong className="text-[#0B1F3A]">Key benefit / lock-in:</strong> {s.possible_benefit_or_cost}
                    </p>
                    <div className="pt-1">
                      <a
                        href={s.official_source_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-semibold text-[#0B1F3A] underline hover:text-[#0F7A55]"
                      >
                        <span>Official Source</span>
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        <span className="no-underline text-[#42546D]">(Checked: {s.last_checked_at})</span>
                      </a>
                    </div>
                  </article>
                ))}
              </div>

              {/* Product Comparison: Desktop Table + Mobile Cards */}
              <div>
                <h4 className="mb-3 text-sm font-bold text-[#0B1F3A]">Compare Everyday Savings Containers</h4>

                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#DCE3EE] uppercase tracking-wide text-[#42546D]">
                        <th className="py-2.5 pr-3 font-semibold">Savings Option</th>
                        <th className="py-2.5 pr-3 font-semibold">Typical Use &amp; Access</th>
                        <th className="py-2.5 pr-3 font-semibold">Safeguards &amp; Risks</th>
                        <th className="py-2.5 pr-3 font-semibold">Rate Status</th>
                        <th className="py-2.5 pr-3 font-semibold">Fit Score</th>
                        <th className="py-2.5 font-semibold">Official Link</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#DCE3EE]">
                      {data.savings_products_comparison.map((p) => (
                        <tr key={p.name} className="align-top">
                          <td className="py-3 pr-3 font-semibold text-[#0B1F3A]">{p.name}</td>
                          <td className="py-3 pr-3 text-[#42546D]">
                            <p className="font-medium text-[#0B1F3A]">{p.typical_use}</p>
                            <p className="mt-0.5">{p.liquidity}</p>
                          </td>
                          <td className="py-3 pr-3 text-[#42546D]">{p.risk_and_safeguard}</td>
                          <td className="py-3 pr-3 text-[#42546D]">{p.rate_status}</td>
                          <td className="whitespace-nowrap py-3 pr-3 font-bold tabular-nums text-[#0F7A55]">
                            {p.weighted_fit_score} / 10
                          </td>
                          <td className="whitespace-nowrap py-3">
                            <a
                              href={p.official_source_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-semibold text-[#0B1F3A] underline hover:text-[#0F7A55]"
                            >
                              <span>Source</span>
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </a>
                            <p className="mt-0.5 text-[11px] text-[#42546D]">Checked: {p.last_checked_at}</p>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <ul className="space-y-3 md:hidden">
                  {data.savings_products_comparison.map((p) => (
                    <li key={p.name} className="rounded-xl border border-[#DCE3EE] bg-[#F7F9FC]/60 p-4 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <h5 className="text-sm font-bold text-[#0B1F3A]">{p.name}</h5>
                        <span className="shrink-0 rounded-md border border-[#0F7A55]/30 bg-[#0F7A55]/10 px-2 py-0.5 text-xs font-bold tabular-nums text-[#0F7A55]">
                          {p.weighted_fit_score} / 10
                        </span>
                      </div>
                      <p className="text-xs text-[#0B1F3A]">{p.typical_use}</p>
                      <p className="text-xs text-[#42546D]">
                        <strong className="text-[#0B1F3A]">Access:</strong> {p.liquidity}
                      </p>
                      <p className="text-xs text-[#42546D]">
                        <strong className="text-[#0B1F3A]">Safeguard &amp; risk:</strong> {p.risk_and_safeguard}
                      </p>
                      <p className="text-xs text-[#42546D]">
                        <strong className="text-[#0B1F3A]">Rates:</strong> {p.rate_status}
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE3EE] pt-2 text-xs">
                        <a
                          href={p.official_source_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex min-h-[36px] items-center gap-1 font-semibold text-[#0B1F3A] underline"
                        >
                          <span>Official Source</span>
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </a>
                        <span className="text-[#42546D]">Checked: {p.last_checked_at}</span>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
};
