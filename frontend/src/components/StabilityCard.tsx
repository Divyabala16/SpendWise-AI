import React, { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronUp, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { FinancialStabilityAssessment } from '../types/finance';
import { HorizontalScrollStrip } from './HorizontalScrollStrip';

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
      ? 'bg-[#ECFDF5] text-[#059669] ring-1 ring-[#A7F3D0]'
      : assessment.status === 'needs_attention'
        ? 'bg-[#FEF2F2] text-[#DC2626] ring-1 ring-[#FECACA]'
        : 'bg-[#EEF2FF] text-[#4F46E5] ring-1 ring-[#C7D2FE]';

  return (
    <div className="card-surface space-y-5 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#ECFDF5] text-[#059669]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-[#0F172A]">Financial Stability Assessment</h3>
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass}`}>
                  {statusLabel}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#475569]">{assessment.scoring_rule}</p>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-[#DDE5F4] bg-[#F8FAFF] px-4 py-2.5 text-right">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#64748B]">Rule-Based Score</p>
          <p
            className={`text-2xl font-bold tabular-nums ${
              assessment.overall_score === null || assessment.overall_score === undefined
                ? 'text-[#0F172A]'
                : assessment.overall_score >= 75
                  ? 'text-[#059669]'
                  : assessment.overall_score < 50
                    ? 'text-[#DC2626]'
                    : 'text-[#4F46E5]'
            }`}
          >
            {assessment.overall_score !== null && assessment.overall_score !== undefined
              ? `${assessment.overall_score} / 100`
              : 'Unavailable'}
          </p>
          <p className="text-[11px] text-[#64748B]">
            Metric coverage: {assessment.available_weight_coverage_pct}%
          </p>
        </div>
      </div>

      {/* Component Indicators (Horizontal Rail on smaller screens, clean row on desktop) */}
      <HorizontalScrollStrip ariaLabel="Stability indicators" itemGapClass="gap-3">
        {assessment.indicators.map((ind) => {
          const indColor =
            ind.status === 'healthy'
              ? 'text-[#059669]'
              : ind.status === 'needs_attention'
                ? 'text-[#DC2626]'
                : 'text-[#0F172A]';
          return (
            <div
              key={ind.key}
              className="card-subtle min-w-[220px] flex-1 snap-start space-y-1.5 p-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#0F172A]">{ind.label}</span>
                <span className="rounded-full bg-[#FFFFFF] px-2 py-0.5 text-[10px] font-semibold text-[#64748B] ring-1 ring-[#E2E8F0]">
                  Wt {ind.weight}%
                </span>
              </div>
              <p className={`text-lg font-bold tabular-nums ${indColor}`}>{ind.value_display}</p>
              <p className="text-[11px] text-[#475569]">
                Score:{' '}
                {ind.weighted_points !== null && ind.weighted_points !== undefined
                  ? `${ind.weighted_points} / ${ind.max_points}`
                  : 'Excluded (missing)'}
              </p>
              {showFormulas && (
                <p className="border-t border-[#E2E8F0] pt-1.5 text-[10px] leading-relaxed text-[#64748B]">
                  {ind.formula}
                </p>
              )}
            </div>
          );
        })}
      </HorizontalScrollStrip>

      {/* Positive Indicators & Identified Risks */}
      {(assessment.positive_indicators.length > 0 || assessment.risks.length > 0) && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-4 space-y-2">
            <p className="flex items-center gap-1.5 text-xs font-bold text-[#059669]">
              <CheckCircle2 className="h-4 w-4" />
              Positive Indicators
            </p>
            {assessment.positive_indicators.length === 0 ? (
              <p className="text-xs text-[#64748B]">No positive threshold metrics available yet.</p>
            ) : (
              <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-[#334155]">
                {assessment.positive_indicators.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-4 space-y-2">
            <p className="flex items-center gap-1.5 text-xs font-bold text-[#DC2626]">
              <ShieldAlert className="h-4 w-4" />
              Identified Financial Risks
            </p>
            {assessment.risks.length === 0 ? (
              <p className="text-xs text-[#64748B]">No critical threshold risks flagged on available indicators.</p>
            ) : (
              <ul className="list-disc space-y-1 pl-4 text-xs leading-relaxed text-[#334155]">
                {assessment.risks.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] pt-3">
        <p className="text-[11px] text-[#64748B]">{assessment.disclaimer}</p>
        <button
          type="button"
          onClick={() => setShowFormulas((v) => !v)}
          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4F46E5] hover:underline"
        >
          {showFormulas ? 'Hide indicator formulas' : 'Show indicator formulas'}
          {showFormulas ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>
  );
};
