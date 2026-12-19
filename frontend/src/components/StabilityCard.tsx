import React, { useState } from 'react';
import { ChevronDown, ChevronUp, ShieldCheck } from 'lucide-react';
import type { FinancialStabilityAssessment } from '../types/finance';

interface StabilityCardProps {
  assessment: FinancialStabilityAssessment;
}

export const StabilityCard: React.FC<StabilityCardProps> = ({ assessment }) => {
  const [showFormulas, setShowFormulas] = useState(false);

  const statusLabel =
    assessment.status === 'strong'
      ? 'Strong'
      : assessment.status === 'moderate'
        ? 'Moderate'
        : assessment.status === 'needs_attention'
          ? 'Needs Attention'
          : 'Insufficient Data';

  const statusBadgeClass =
    assessment.status === 'strong'
      ? 'border border-[#16C79A]/30 bg-[#16C79A]/15 text-[#16C79A]'
      : assessment.status === 'needs_attention'
        ? 'border border-[#E47777]/30 bg-[#E47777]/15 text-[#E47777]'
        : 'border border-[#D9B66F]/30 bg-[#D9B66F]/15 text-[#D9B66F]';

  const scoreColorClass =
    assessment.overall_score === null || assessment.overall_score === undefined
      ? 'text-[#E7F0EA]'
      : assessment.overall_score >= 75
        ? 'text-[#16C79A]'
        : assessment.overall_score < 50
          ? 'text-[#E47777]'
          : 'text-[#D9B66F]';

  return (
    <section aria-label="Financial health summary" className="card-surface space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#24372E] pb-3.5">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#16C79A]/35 bg-[#16C79A]/10 text-[#16C79A]">
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-[#E7F0EA]">Financial Stability</h3>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass}`}>
                {statusLabel}
              </span>
            </div>
            <p className="text-[11px] text-[#66796F]">
              Rule-based check across {assessment.indicators.length} key indicators · {assessment.available_weight_coverage_pct}% metric coverage
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-right">
            <p className="text-[10px] uppercase tracking-wider text-[#66796F]">Score</p>
            <p className={`text-xl font-bold tabular-nums ${scoreColorClass}`}>
              {assessment.overall_score !== null && assessment.overall_score !== undefined ? (
                <>
                  {assessment.overall_score}{' '}
                  <span className="text-xs font-medium text-[#66796F]">/ 100</span>
                </>
              ) : (
                'Unavailable'
              )}
            </p>
          </div>
          <button
            type="button"
            aria-expanded={showFormulas}
            onClick={() => setShowFormulas((v) => !v)}
            className="btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs"
          >
            <span>{showFormulas ? 'Hide details' : 'View details'}</span>
            {showFormulas ? (
              <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Indicator Tiles Grid with Bottom Accent Progress Bar (My-ui.docx Page 2) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {assessment.indicators.map((ind) => {
          const indColor =
            ind.status === 'healthy'
              ? 'text-[#16C79A]'
              : ind.status === 'needs_attention'
                ? 'text-[#E47777]'
                : 'text-[#D9B66F]';
          const barColor =
            ind.status === 'healthy'
              ? 'bg-[#16C79A]'
              : ind.status === 'needs_attention'
                ? 'bg-[#E47777]'
                : 'bg-[#D9B66F]';
          return (
            <div key={ind.key} className="card-subtle flex flex-col justify-between gap-2 p-3">
              <div className="flex items-baseline justify-between gap-2">
                <p className="truncate text-[11px] font-medium text-[#91A49A]">{ind.label}</p>
                <p className={`shrink-0 text-xs font-bold tabular-nums ${indColor}`}>{ind.value_display}</p>
              </div>
              <div className="h-1 w-full overflow-hidden rounded-full bg-[#121E19]">
                <div className={`h-full w-full rounded-full ${barColor}`} />
              </div>
              {showFormulas && (
                <p className="text-[11px] leading-snug text-[#66796F]">
                  {ind.formula} (Weight {ind.weight}%)
                </p>
              )}
            </div>
          );
        })}
      </div>

      {/* Strengths & Risks */}
      {(assessment.positive_indicators.length > 0 || assessment.risks.length > 0) && (
        <div className="grid grid-cols-1 gap-4 border-t border-[#24372E] pt-3 md:grid-cols-2">
          <div>
            <p className="mb-1 text-xs font-semibold text-[#16C79A]">What Looks Healthy</p>
            {assessment.positive_indicators.length === 0 ? (
              <p className="text-xs text-[#66796F]">None flagged yet.</p>
            ) : (
              <ul className="list-disc space-y-1 pl-4 text-xs text-[#91A49A]">
                {assessment.positive_indicators.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <p className="mb-1 text-xs font-semibold text-[#E47777]">Risks to Watch</p>
            {assessment.risks.length === 0 ? (
              <p className="text-xs text-[#66796F]">No critical risks flagged.</p>
            ) : (
              <ul className="list-disc space-y-1 pl-4 text-xs text-[#91A49A]">
                {assessment.risks.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {showFormulas && (
        <p className="rounded-lg border border-[#24372E] bg-[#172720] px-3 py-2 text-xs text-[#91A49A]">
          {assessment.scoring_rule} · {assessment.disclaimer}
        </p>
      )}
    </section>
  );
};
