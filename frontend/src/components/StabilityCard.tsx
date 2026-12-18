import React, { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronUp, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { FinancialStabilityAssessment } from '../types/finance';

interface StabilityCardProps {
  assessment: FinancialStabilityAssessment;
}

export const StabilityCard: React.FC<StabilityCardProps> = ({ assessment }) => {
  const [showFormulas, setShowFormulas] = useState(false);

  const statusLabel =
    assessment.status === 'strong'
      ? 'Strong Position'
      : assessment.status === 'moderate'
        ? 'Steady / Moderate'
        : assessment.status === 'needs_attention'
          ? 'Needs Attention'
          : 'Insufficient Data';

  const statusBadgeClass =
    assessment.status === 'strong'
      ? 'border-[#0F7A55]/30 bg-[#0F7A55]/10 text-[#0F7A55]'
      : assessment.status === 'needs_attention'
        ? 'border-[#B91C1C]/30 bg-[#FEF2F2] text-[#B91C1C]'
        : 'border-[#DCE3EE] bg-[#F7F9FC] text-[#0B1F3A]';

  const scoreColorClass =
    assessment.overall_score === null || assessment.overall_score === undefined
      ? 'text-[#0B1F3A]'
      : assessment.overall_score >= 75
        ? 'text-[#0F7A55]'
        : assessment.overall_score < 50
          ? 'text-[#B91C1C]'
          : 'text-[#0B1F3A]';

  return (
    <section aria-label="Household financial health overview" className="card-surface space-y-5 p-5 sm:p-6">
      <div className="flex flex-col justify-between gap-4 border-b border-[#DCE3EE] pb-4 sm:flex-row sm:items-start">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#0F7A55]/10 text-[#0F7A55]">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-bold text-[#0B1F3A] sm:text-lg">Financial Health Score</h3>
              <span className={`rounded-md border px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass}`}>
                {statusLabel}
              </span>
              <span className="rounded-md border border-[#DCE3EE] bg-[#F7F9FC] px-2 py-0.5 text-[11px] font-medium text-[#42546D]">
                Calculated
              </span>
            </div>
            <p className="mt-1 text-xs text-[#42546D]">Based on recorded household ratios.</p>
          </div>
        </div>

        <div className="shrink-0 rounded-xl border border-[#DCE3EE] bg-[#F7F9FC] px-4 py-3 sm:text-right">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#42546D]">Stability Score</p>
          <p className={`mt-0.5 text-2xl font-bold tabular-nums ${scoreColorClass}`}>
            {assessment.overall_score !== null && assessment.overall_score !== undefined
              ? `${assessment.overall_score} / 100`
              : 'Unavailable'}
          </p>
          <p className="text-xs text-[#42546D]">Data coverage: {assessment.available_weight_coverage_pct}%</p>
        </div>
      </div>

      {/* 4 Component Metrics Grid (Clean on Desktop, Tablet & Mobile without hidden horizontal scroll) */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {assessment.indicators.map((ind) => {
          const indColor =
            ind.status === 'healthy'
              ? 'text-[#0F7A55]'
              : ind.status === 'needs_attention'
                ? 'text-[#B91C1C]'
                : 'text-[#0B1F3A]';
          return (
            <div key={ind.key} className="card-subtle space-y-1.5 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#0B1F3A]">{ind.label}</span>
                <span className="shrink-0 rounded border border-[#DCE3EE] bg-[#FFFFFF] px-2 py-0.5 text-[11px] font-medium text-[#42546D]">
                  Weight {ind.weight}%
                </span>
              </div>
              <p className={`text-lg font-bold tabular-nums ${indColor}`}>{ind.value_display}</p>
              <p className="text-xs text-[#42546D]">
                Points:{' '}
                {ind.weighted_points !== null && ind.weighted_points !== undefined
                  ? `${ind.weighted_points} / ${ind.max_points}`
                  : 'Excluded (missing data)'}
              </p>
              {showFormulas && (
                <p className="border-t border-[#DCE3EE] pt-1.5 text-[11px] leading-relaxed text-[#42546D]">
                  {ind.formula}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {/* Strengths vs. Risks */}
      {(assessment.positive_indicators.length > 0 || assessment.risks.length > 0) && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-[#DCE3EE] bg-[#FFFFFF] p-4 space-y-2">
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#0F7A55]">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>What Looks Healthy</span>
            </p>
            {assessment.positive_indicators.length === 0 ? (
              <p className="text-xs text-[#42546D]">No healthy threshold indicators available yet.</p>
            ) : (
              <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-[#42546D]">
                {assessment.positive_indicators.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-[#DCE3EE] bg-[#FFFFFF] p-4 space-y-2">
            <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-[#B91C1C]">
              <ShieldAlert className="h-4 w-4" aria-hidden="true" />
              <span>Financial Risks to Watch</span>
            </p>
            {assessment.risks.length === 0 ? (
              <p className="text-xs text-[#42546D]">No critical threshold risks flagged on available records.</p>
            ) : (
              <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-[#42546D]">
                {assessment.risks.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {showFormulas && (
        <div className="rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] px-3.5 py-2.5 text-xs text-[#42546D]">
          <strong className="text-[#0B1F3A]">Scoring rule:</strong> {assessment.scoring_rule}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DCE3EE] pt-3">
        <p className="text-xs text-[#42546D]">{assessment.disclaimer}</p>
        <button
          type="button"
          aria-expanded={showFormulas}
          onClick={() => setShowFormulas((v) => !v)}
          className="inline-flex min-h-[36px] items-center gap-1 text-xs font-semibold text-[#0B1F3A] hover:text-[#0F7A55]"
        >
          <span>{showFormulas ? 'Hide formulas' : 'Show formulas'}</span>
          {showFormulas ? (
            <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </button>
      </div>
    </section>
  );
};
