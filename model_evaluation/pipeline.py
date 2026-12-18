"""End-to-end offline preprocessing pipeline for SpendWise AI synthetic financial data."""

from __future__ import annotations

import csv
from collections import defaultdict
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, List, Sequence, Tuple

from model_evaluation.aggregator import aggregate_household_months, analyze_temporal_continuity
from model_evaluation.loader import LoadedDataset, RawLoadedRow, load_source_csv
from model_evaluation.report import build_preprocessing_report, write_report_files
from model_evaluation.rules import ProcessedRecord, process_row
from model_evaluation.schema import (
    DEFAULT_SCHEMA_CONFIG,
    ESSENTIAL_IDENTIFIER_COLUMNS,
    FINANCIAL_COLUMNS,
    HOUSEHOLD_SUM_COLUMNS,
    RAW_AUDIT_COLUMNS,
    SchemaConfig,
)


@dataclass
class PipelineResult:
    report: Dict[str, Any]
    retained_records: List[ProcessedRecord]
    quarantined_records: List[ProcessedRecord]
    household_summary_rows: List[Dict[str, Any]]


def _format_csv_cell(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, bool):
        return "true" if value else "false"
    return str(value)


def _cleaned_fieldnames() -> List[str]:
    base_cols = [
        "source_row_number",
        "record_status",
        "needs_review",
        "validation_errors",
        "validation_warnings",
        "record_id",
        "household_id",
        "member_id",
        "month",
        "age_group",
        "is_shared_in_household",
        "monthly_income_inr",
        "monthly_expenses_inr",
        "essential_expenses_inr",
        "discretionary_expenses_inr",
        "savings_balance_inr",
        "has_loan",
        "loan_status",
        "loan_type",
        "loan_outstanding_inr",
        "monthly_emi_inr",
        "loan_interest_rate_pct",
        "recurring_bills_inr",
        "overdue_bills_inr",
        "iou_lent_inr",
        "iou_borrowed_inr",
        "has_goal",
        "goal_status",
        "goal_target_inr",
        "goal_current_inr",
        "goal_months_remaining",
        "monthly_surplus_inr",
        "essential_expense_share",
        "monthly_emi_to_income_ratio",
        "goal_gap_inr",
        "emergency_fund_months",
        "derived_feature_failure_reasons",
    ]
    missing_cols = [f"{col}_is_missing" for col in FINANCIAL_COLUMNS]
    return base_cols + list(RAW_AUDIT_COLUMNS) + missing_cols


def _quarantine_fieldnames() -> List[str]:
    return [
        "source_row_number",
        "record_status",
        "quarantine_reasons",
        "validation_errors",
        "validation_warnings",
    ] + [c for c in _cleaned_fieldnames() if c not in ("source_row_number", "record_status", "needs_review", "validation_errors", "validation_warnings")]


def _household_summary_fieldnames() -> List[str]:
    cols = [
        "household_id",
        "month",
        "total_retained_member_records",
        "included_shared_member_count",
        "excluded_private_member_count",
        "excluded_unknown_sharing_member_count",
        "needs_review_member_count",
        "household_monthly_surplus_inr_complete",
        "incomplete_fields_summary",
    ]
    for c in HOUSEHOLD_SUM_COLUMNS:
        cols.extend(
            [
                f"{c}_complete",
                f"{c}_partial_sum",
                f"{c}_missing_member_count",
                f"{c}_is_complete",
            ]
        )
    return cols


def _record_to_csv_row(rec: ProcessedRecord, fieldnames: Sequence[str]) -> Dict[str, str]:
    merged: Dict[str, Any] = {
        **rec.data,
        **rec.missingness_flags,
        "record_status": rec.record_status,
        "needs_review": rec.needs_review,
        "validation_errors": "; ".join(rec.validation_errors),
        "validation_warnings": "; ".join(rec.validation_warnings),
        "quarantine_reasons": "; ".join(rec.quarantine_reasons),
    }
    return {col: _format_csv_cell(merged.get(col)) for col in fieldnames}


def _write_csv(path: Path, fieldnames: Sequence[str], rows: List[Dict[str, str]]) -> None:
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames)
        writer.writeheader()
        for row in rows:
            writer.writerow(row)


def run_preprocessing_pipeline(
    input_csv: Path,
    output_dir: Path,
    config: SchemaConfig = DEFAULT_SCHEMA_CONFIG,
) -> PipelineResult:
    """Execute complete offline preprocessing pipeline without altering source CSV."""
    output_dir.mkdir(parents=True, exist_ok=True)
    dataset: LoadedDataset = load_source_csv(input_csv, config=config)

    # First pass: index missing essential IDs & duplicate conflicts across ALL source rows
    record_id_rows: Dict[str, List[int]] = defaultdict(list)
    hmm_rows: Dict[Tuple[str, str, str], List[int]] = defaultdict(list)

    for raw_row in dataset.rows:
        vals = raw_row.raw_values
        rid = vals.get("record_id")
        hid = vals.get("household_id")
        mid = vals.get("member_id")
        mon = vals.get("month")
        if rid is not None:
            record_id_rows[rid].append(raw_row.source_row_number)
        if hid is not None and mid is not None and mon is not None:
            hmm_rows[(hid, mid, mon)].append(raw_row.source_row_number)

    duplicate_record_ids: Dict[str, List[int]] = {
        rid: row_nums for rid, row_nums in sorted(record_id_rows.items()) if len(row_nums) > 1
    }
    duplicate_hmm: Dict[str, List[int]] = {
        f"{k[0]}|{k[1]}|{k[2]}": row_nums for k, row_nums in sorted(hmm_rows.items()) if len(row_nums) > 1
    }

    retained: List[ProcessedRecord] = []
    quarantined: List[ProcessedRecord] = []

    for raw_row in dataset.rows:
        proc = process_row(raw_row, config=config)
        vals = raw_row.raw_values
        q_reasons: List[str] = []

        missing_ids = [col for col in ESSENTIAL_IDENTIFIER_COLUMNS if vals.get(col) is None]
        if missing_ids:
            q_reasons.append(f"missing_essential_identifier:{','.join(missing_ids)}")

        rid = vals.get("record_id")
        if rid is not None and rid in duplicate_record_ids:
            q_reasons.append(f"duplicate_record_id:{rid}")

        hid, mid, mon = vals.get("household_id"), vals.get("member_id"), vals.get("month")
        if hid is not None and mid is not None and mon is not None:
            hmm_key = f"{hid}|{mid}|{mon}"
            if hmm_key in duplicate_hmm:
                q_reasons.append(f"duplicate_household_member_month:{hmm_key}")

        if q_reasons:
            proc.quarantined = True
            proc.quarantine_reasons.extend(q_reasons)
            quarantined.append(proc)
        else:
            retained.append(proc)

    # Exact 1-to-1 source row reconciliation guard
    input_row_nums = {r.source_row_number for r in dataset.rows}
    retained_row_nums = {r.source_row_number for r in retained}
    quarantined_row_nums = {r.source_row_number for r in quarantined}
    if not retained_row_nums.isdisjoint(quarantined_row_nums) or (retained_row_nums | quarantined_row_nums) != input_row_nums:
        raise RuntimeError("Row accounting invariant violated: source rows do not partition cleanly.")

    # Sort retained records chronologically per household and member without altering source values
    retained.sort(
        key=lambda r: (
            str(r.data.get("household_id") or ""),
            str(r.data.get("member_id") or ""),
            str(r.data.get("month") or ""),
            r.source_row_number,
        )
    )

    aggregation = aggregate_household_months(retained, config=config)
    temporal_quality = analyze_temporal_continuity(retained, config=config)

    cleaned_path = output_dir / "cleaned_member_month.csv"
    quarantined_path = output_dir / "quarantined_records.csv"
    household_path = output_dir / "household_month_summary.csv"
    report_json_path = output_dir / "preprocessing_report.json"
    report_md_path = output_dir / "preprocessing_report.md"

    cleaned_fields = _cleaned_fieldnames()
    quarantine_fields = _quarantine_fieldnames()
    hh_fields = _household_summary_fieldnames()

    _write_csv(cleaned_path, cleaned_fields, [_record_to_csv_row(r, cleaned_fields) for r in retained])
    _write_csv(quarantined_path, quarantine_fields, [_record_to_csv_row(r, quarantine_fields) for r in quarantined])
    _write_csv(
        household_path,
        hh_fields,
        [{col: _format_csv_cell(r.get(col)) for col in hh_fields} for r in aggregation.summary_rows],
    )

    output_paths = {
        "cleaned_member_month": str(cleaned_path),
        "quarantined_records": str(quarantined_path),
        "household_month_summary": str(household_path),
        "preprocessing_report_json": str(report_json_path),
        "preprocessing_report_markdown": str(report_md_path),
    }

    report = build_preprocessing_report(
        dataset=dataset,
        retained=retained,
        quarantined=quarantined,
        duplicate_record_id_conflicts=duplicate_record_ids,
        hmm_duplicate_conflicts=duplicate_hmm,
        aggregation=aggregation,
        temporal_quality=temporal_quality,
        output_paths=output_paths,
    )
    write_report_files(report, report_json_path, report_md_path)

    return PipelineResult(
        report=report,
        retained_records=retained,
        quarantined_records=quarantined,
        household_summary_rows=aggregation.summary_rows,
    )
