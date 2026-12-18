"""Machine-readable JSON and Markdown preprocessing report generator."""

from __future__ import annotations

import json
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

from model_evaluation.aggregator import HouseholdAggregationResult
from model_evaluation.loader import LoadedDataset
from model_evaluation.rules import ProcessedRecord
from model_evaluation.schema import DERIVED_FEATURE_COLUMNS, FINANCIAL_COLUMNS, SOURCE_COLUMNS


def build_preprocessing_report(
    dataset: LoadedDataset,
    retained: List[ProcessedRecord],
    quarantined: List[ProcessedRecord],
    duplicate_record_id_conflicts: Dict[str, List[int]],
    hmm_duplicate_conflicts: Dict[str, List[int]],
    aggregation: HouseholdAggregationResult,
    temporal_quality: Dict[str, Any],
    output_paths: Dict[str, str],
) -> Dict[str, Any]:
    """Build reconciled JSON audit dictionary covering every required preprocessing metric."""
    input_rows = len(dataset.rows)
    retained_rows = len(retained)
    quarantined_rows = len(quarantined)
    needs_review_rows = sum(1 for r in retained if r.needs_review)

    # Original missing-value counts across all loaded source rows
    missing_counts_by_source_col: Dict[str, int] = {
        col: sum(1 for row in dataset.rows if row.raw_values.get(col) is None)
        for col in SOURCE_COLUMNS
    }

    # Missingness indicator counts across retained cleaned rows
    missingness_indicator_counts: Dict[str, int] = {
        f"{col}_is_missing": sum(1 for r in retained if r.missingness_flags.get(f"{col}_is_missing", False))
        for col in FINANCIAL_COLUMNS
    }

    # Validation error & warning breakdown across all processed rows
    error_counts: Counter[str] = Counter()
    warning_counts: Counter[str] = Counter()
    quarantine_reason_counts: Counter[str] = Counter()

    for r in retained:
        for err in r.validation_errors:
            error_counts[err.split(":", 1)[0]] += 1
        for warn in r.validation_warnings:
            warning_counts[warn.split(":", 1)[0]] += 1

    for r in quarantined:
        for qr in r.quarantine_reasons:
            quarantine_reason_counts[qr.split(":", 1)[0]] += 1
        for err in r.validation_errors:
            error_counts[err.split(":", 1)[0]] += 1
        for warn in r.validation_warnings:
            warning_counts[warn.split(":", 1)[0]] += 1

    loan_status_counts: Counter[str] = Counter()
    goal_status_counts: Counter[str] = Counter()
    derived_feature_failure_counts: Dict[str, Dict[str, int]] = {
        col: {} for col in DERIVED_FEATURE_COLUMNS
    }

    for r in retained:
        ls = r.data.get("loan_status")
        loan_status_counts[str(ls) if ls is not None else "missing"] += 1
        gs = r.data.get("goal_status")
        goal_status_counts[str(gs) if gs is not None else "missing"] += 1
        for feat, reason in r.feature_failure_reasons.items():
            derived_feature_failure_counts[feat][reason] = (
                derived_feature_failure_counts[feat].get(reason, 0) + 1
            )

    input_set = {r.source_row_number for r in dataset.rows}
    ret_set = {r.source_row_number for r in retained}
    quar_set = {r.source_row_number for r in quarantined}
    exact_accounting = (
        input_rows == retained_rows + quarantined_rows
        and ret_set.isdisjoint(quar_set)
        and (ret_set | quar_set) == input_set
    )

    return {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "source_csv": str(dataset.source_path),
        "unexpected_source_columns": list(dataset.unexpected_columns),
        "row_reconciliation": {
            "input_rows": input_rows,
            "retained_rows": retained_rows,
            "quarantined_rows": quarantined_rows,
            "reconciled": exact_accounting,
            "exact_source_row_accounting": exact_accounting,
            "needs_review_rows": needs_review_rows,
            "valid_clean_rows": retained_rows - needs_review_rows,
        },
        "missing_values_by_source_column": missing_counts_by_source_col,
        "missingness_indicator_counts_retained": missingness_indicator_counts,
        "validation_summary": {
            "total_validation_errors": sum(error_counts.values()),
            "total_validation_warnings": sum(warning_counts.values()),
            "error_counts_by_rule": dict(sorted(error_counts.items())),
            "warning_counts_by_rule": dict(sorted(warning_counts.items())),
            "quarantine_reason_counts": dict(sorted(quarantine_reason_counts.items())),
        },
        "duplicate_conflicts": {
            "duplicate_record_id_count": len(duplicate_record_id_conflicts),
            "duplicate_record_id_conflicts": duplicate_record_id_conflicts,
            "household_member_month_duplicate_count": len(hmm_duplicate_conflicts),
            "household_member_month_duplicate_conflicts": hmm_duplicate_conflicts,
        },
        "loan_status_counts_retained": dict(sorted(loan_status_counts.items())),
        "goal_status_counts_retained": dict(sorted(goal_status_counts.items())),
        "household_aggregation_summary": {
            "household_month_rows": len(aggregation.summary_rows),
            "privacy_excluded_member_records": aggregation.total_privacy_excluded_records,
            "unknown_sharing_excluded_member_records": aggregation.total_unknown_sharing_excluded_records,
            "total_excluded_from_shared_totals": (
                aggregation.total_privacy_excluded_records
                + aggregation.total_unknown_sharing_excluded_records
            ),
            "skipped_invalid_month_records": aggregation.skipped_invalid_month_records,
        },
        "temporal_quality": temporal_quality,
        "derived_feature_failures": {
            col: {
                "total_missing": sum(reasons.values()),
                "reasons": dict(sorted(reasons.items())),
            }
            for col, reasons in derived_feature_failure_counts.items()
        },
        "output_files": output_paths,
    }


def render_markdown_report(report: Dict[str, Any]) -> str:
    """Format the preprocessing audit report as readable Markdown."""
    rec = report["row_reconciliation"]
    val = report["validation_summary"]
    dups = report["duplicate_conflicts"]
    hh = report["household_aggregation_summary"]
    tq = report["temporal_quality"]

    lines: List[str] = [
        "# SpendWise AI — Synthetic Dataset Preprocessing Report",
        "",
        f"- **Generated (UTC):** `{report['generated_at_utc']}`",
        f"- **Source CSV (Read-Only):** `{report['source_csv']}`",
        f"- **Unexpected Columns:** `{', '.join(report['unexpected_source_columns']) or 'None'}`",
        "",
        "## 1. Row Reconciliation & Quality Summary",
        "",
        "| Metric | Count |",
        "| :--- | ---: |",
        f"| Input Rows | {rec['input_rows']} |",
        f"| Retained Rows (`cleaned_member_month.csv`) | {rec['retained_rows']} |",
        f"| Quarantined Rows (`quarantined_records.csv`) | {rec['quarantined_rows']} |",
        f"| Reconciled (`input == retained + quarantined`) | `{rec['reconciled']}` |",
        f"| Needs Review (retained with errors) | {rec['needs_review_rows']} |",
        f"| Clean Valid Rows | {rec['valid_clean_rows']} |",
        f"| Validation Errors | {val['total_validation_errors']} |",
        f"| Validation Warnings | {val['total_validation_warnings']} |",
        f"| Duplicate `record_id` Conflicts | {dups['duplicate_record_id_count']} |",
        f"| Duplicate `(household_id, member_id, month)` Conflicts | {dups['household_member_month_duplicate_count']} |",
        f"| Privacy Excluded Records (`is_shared_in_household = false`) | {hh['privacy_excluded_member_records']} |",
        f"| Unknown Sharing Excluded Records (`is_shared_in_household` missing) | {hh['unknown_sharing_excluded_member_records']} |",
        "",
        "## 2. Loan & Goal Status Counts (Retained)",
        "",
        "### Loan Status Counts",
        "| Loan Status | Rows |",
        "| :--- | ---: |",
    ]
    for k, v in report["loan_status_counts_retained"].items():
        lines.append(f"| `{k}` | {v} |")

    lines.extend(["", "### Goal Status Counts", "| Goal Status | Rows |", "| :--- | ---: |"])
    for k, v in report["goal_status_counts_retained"].items():
        lines.append(f"| `{k}` | {v} |")

    lines.extend(
        [
            "",
            "## 3. Temporal Quality & Continuity",
            "",
            f"- **Member series evaluated:** {tq['member_series_count']}",
            f"- **Household series evaluated:** {tq['household_series_count']}",
            f"- **Missing months across member series:** {tq['total_member_missing_months']}",
            f"- **Missing months across household series:** {tq['total_household_missing_months']}",
            f"- **Out-of-order input member series detected (sorted chronologically in output):** {tq['out_of_order_member_series_count']}",
            "",
            "## 4. Derived Feature Calculation Failures",
            "",
            "| Feature | Missing Outputs | Failure Reasons |",
            "| :--- | ---: | :--- |",
        ]
    )
    for feat, info in report["derived_feature_failures"].items():
        reason_str = ", ".join(f"`{r}` ({c})" for r, c in info["reasons"].items()) or "None"
        lines.append(f"| `{feat}` | {info['total_missing']} | {reason_str} |")

    lines.extend(["", "## 5. Missing-Value Counts (Raw Source)", "", "| Source Column | Missing Count |", "| :--- | ---: |"])
    for col, cnt in report["missing_values_by_source_column"].items():
        if cnt > 0:
            lines.append(f"| `{col}` | {cnt} |")
    if all(cnt == 0 for cnt in report["missing_values_by_source_column"].values()):
        lines.append("| *(none)* | 0 |")

    lines.extend(["", "## 6. Output Artifacts", ""])
    for name, path in report["output_files"].items():
        lines.append(f"- **{name}:** `{path}`")
    lines.append("")
    return "\n".join(lines)


def write_report_files(report: Dict[str, Any], json_path: Path, md_path: Path) -> None:
    json_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    md_path.write_text(render_markdown_report(report), encoding="utf-8")
