import React from 'react';
import { CheckCircle2, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { FinancialStabilityAssessment } from '../types/finance';

interface StabilityCardProps {
  assessment: FinancialStabilityAssessment;
}

export const StabilityCard: React.FC<StabilityCardProps> = ({ assessment }) => {
  const statusLabel =
    assessment.status === 'strong'
      ? 'Strong'
      : assessment.status === 'moderate'
        ? 'Moderate'
        : assessment.status === 'needs_attention'
          ? 'Needs Attention'
          : 'Insufficient Data';

  const statusColorClass =
    assessment.status === 'strong'
      ? 'border-[#0F7A55] text-[#0F7A55]'
      : assessment.status === 'needs_attention'
        ? 'border-[#B91C1C] text-[#B91C1C]'
        : 'border-[#DCE3EE] text-[#0B1F3A]';

  return (
    <div className="card-surface p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#0F7A55]" />
            <h3 className="text-base font-bold text-[#0B1F3A]">Financial Stability Assessment</h3>
            <span className={`rounded border px-2 py-0.5 text-xs font-semibold ${statusColorClass}`}>
              {statusLabel}
            </span>
          </div>
          <p className="text-xs text-[#0B1F3A]/75">{assessment.scoring_rule}</p>
        </div>

        <div className="rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] px-4 py-2 text-right">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#0B1F3A]/60">
            Rule-Based Score
          </p>
          <p
            className={`text-2xl font-bold ${
              assessment.overall_score === null || assessment.overall_score === undefined
                ? 'text-[#0B1F3A]'
                : assessment.overall_score >= 75
                  ? 'text-[#0F7A55]'
                  : assessment.overall_score < 50
                    ? 'text-[#B91C1C]'
                    : 'text-[#0B1F3A]'
            }`}
          >
            {assessment.overall_score !== null && assessment.overall_score !== undefined
              ? `${assessment.overall_score} / 100`
              : 'Unavailable'}
          </p>
          <p className="text-[11px] text-[#0B1F3A]/65">
            Metric coverage: {assessment.available_weight_coverage_pct}%
          </p>
        </div>
      </div>

      {/* Component Indicators */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
        {assessment.indicators.map((ind) => {
          const indColor =
            ind.status === 'healthy'
              ? 'text-[#0F7A55]'
              : ind.status === 'needs_attention'
                ? 'text-[#B91C1C]'
                : 'text-[#0B1F3A]';
          return (
            <div key={ind.key} className="rounded-lg border border-[#DCE3EE] bg-[#F7F9FC] p-3 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#0B1F3A]">{ind.label}</span>
                <span className="text-[10px] text-[#0B1F3A]/60">Wt {ind.weight}%</span>
              </div>
              <p className={`text-sm font-bold ${indColor}`}>{ind.value_display}</p>
              <p className="text-[11px] text-[#0B1F3A]/70">
                Points:{' '}
                {ind.weighted_points !== null && ind.weighted_points !== undefined
                  ? `${ind.weighted_points} / ${ind.max_points}`
                  : 'Excluded (missing)'}
              </p>
              <p className="text-[10px] text-[#0B1F3A]/60">{ind.formula}</p>
            </div>
          );
        })}
      </div>

      {/* Positive Indicators & Identified Risks */}
      {(assessment.positive_indicators.length > 0 || assessment.risks.length > 0) && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-[#DCE3EE] bg-[#FFFFFF] p-3.5 space-y-1.5">
            <p className="flex items-center gap-1.5 text-xs font-bold text-[#0F7A55]">
              <CheckCircle2 className="h-4 w-4" />
              Positive Indicators
            </p>
            {assessment.positive_indicators.length === 0 ? (
              <p className="text-xs text-[#0B1F3A]/65">No positive threshold metrics available yet.</p>
            ) : (
              <ul className="list-disc space-y-1 pl-4 text-xs text-[#0B1F3A]/85">
                {assessment.positive_indicators.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-lg border border-[#DCE3EE] bg-[#FFFFFF] p-3.5 space-y-1.5">
            <p className="flex items-center gap-1.5 text-xs font-bold text-[#B91C1C]">
              <ShieldAlert className="h-4 w-4" />
              Identified Financial Risks
            </p>
            {assessment.risks.length === 0 ? (
              <p className="text-xs text-[#0B1F3A]/65">No critical threshold risks flagged on available indicators.</p>
            ) : (
              <ul className="list-disc space-y-1 pl-4 text-xs text-[#0B1F3A]/85">
                {assessment.risks.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <p className="text-[11px] text-[#0B1F3A]/65">{assessment.disclaimer}</p>
    </div>
  );
};
