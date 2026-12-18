"""Comprehensive automated tests for SpendWise AI offline preprocessing pipeline."""

from __future__ import annotations

import csv
import hashlib
import json
from pathlib import Path
from typing import Dict, List

import pytest

from model_evaluation.loader import SchemaLoadError
from model_evaluation.pipeline import run_preprocessing_pipeline
from model_evaluation.run_preprocessing import main as cli_main
from model_evaluation.schema import FINANCIAL_COLUMNS, RAW_AUDIT_COLUMNS, SOURCE_COLUMNS, SchemaConfig


def _make_base_row(**overrides: str) -> Dict[str, str]:
    row = {
        "record_id": "rec-001",
        "household_id": "hh-001",
        "member_id": "mem-001",
        "month": "2026-01",
        "age_group": "adult",
        "is_shared_in_household": "true",
        "monthly_income_inr": "100000",
        "monthly_expenses_inr": "50000",
        "essential_expenses_inr": "35000",
        "discretionary_expenses_inr": "15000",
        "savings_balance_inr": "210000",
        "has_loan": "false",
        "loan_status": "no_loan",
        "loan_type": "not_applicable",
        "loan_outstanding_inr": "0",
        "monthly_emi_inr": "0",
        "loan_interest_rate_pct": "",
        "recurring_bills_inr": "5000",
        "overdue_bills_inr": "0",
        "iou_lent_inr": "0",
        "iou_borrowed_inr": "0",
        "has_goal": "false",
        "goal_target_inr": "0",
        "goal_current_inr": "0",
        "goal_months_remaining": "",
    }
    row.update(overrides)
    return row


def _write_csv(path: Path, rows: List[Dict[str, str]], columns: tuple = SOURCE_COLUMNS) -> Path:
    with path.open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=columns)
        writer.writeheader()
        for r in rows:
            writer.writerow(r)
    return path


def _read_csv(path: Path) -> List[Dict[str, str]]:
    with path.open("r", encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


def test_1_optional_null_retained_and_missingness_tracked(tmp_path: Path) -> None:
    csv_path = _write_csv(
        tmp_path / "in.csv",
        [_make_base_row(recurring_bills_inr="NA", iou_lent_inr="unknown", discretionary_expenses_inr="null")],
    )
    res = run_preprocessing_pipeline(csv_path, tmp_path / "out")

    assert res.report["row_reconciliation"]["input_rows"] == 1
    assert res.report["row_reconciliation"]["retained_rows"] == 1
    assert res.report["row_reconciliation"]["quarantined_rows"] == 0
    rec = res.retained_records[0]
    assert rec.data["recurring_bills_inr"] is None
    assert rec.data["iou_lent_inr"] is None
    assert rec.missingness_flags["recurring_bills_inr_is_missing"] is True
    assert rec.missingness_flags["monthly_income_inr_is_missing"] is False


def test_2_numeric_zero_distinct_from_missing(tmp_path: Path) -> None:
    csv_path = _write_csv(
        tmp_path / "in.csv",
        [_make_base_row(overdue_bills_inr="0", recurring_bills_inr="", iou_borrowed_inr="0.0")],
    )
    res = run_preprocessing_pipeline(csv_path, tmp_path / "out")
    rec = res.retained_records[0]
    assert rec.data["overdue_bills_inr"] == 0.0
    assert rec.missingness_flags["overdue_bills_inr_is_missing"] is False
    assert rec.data["recurring_bills_inr"] is None
    assert rec.missingness_flags["recurring_bills_inr_is_missing"] is True
    assert rec.data["iou_borrowed_inr"] == 0.0
    assert rec.missingness_flags["iou_borrowed_inr_is_missing"] is False


def test_3_explicit_has_loan_false_sets_zero_and_preserves_original_missingness(tmp_path: Path) -> None:
    csv_path = _write_csv(
        tmp_path / "in.csv",
        [
            _make_base_row(
                has_loan="false",
                loan_status="",
                loan_type="",
                loan_outstanding_inr="",
                monthly_emi_inr="N/A",
                loan_interest_rate_pct="",
            )
        ],
    )
    res = run_preprocessing_pipeline(csv_path, tmp_path / "out")
    rec = res.retained_records[0]
    assert rec.needs_review is False
    assert rec.data["loan_outstanding_inr"] == 0.0
    assert rec.data["monthly_emi_inr"] == 0.0
    assert rec.data["loan_status"] == "no_loan"
    assert rec.data["loan_type"] == "not_applicable"
    assert rec.data["loan_interest_rate_pct"] is None
    assert rec.missingness_flags["loan_outstanding_inr_is_missing"] is True
    assert rec.missingness_flags["monthly_emi_inr_is_missing"] is True


def test_4_has_loan_true_with_missing_details_sets_details_unknown(tmp_path: Path) -> None:
    csv_path = _write_csv(
        tmp_path / "in.csv",
        [
            _make_base_row(
                has_loan="true",
                loan_status="complete",
                loan_type="home",
                loan_outstanding_inr="unknown",
                monthly_emi_inr="",
                loan_interest_rate_pct="8.65",
            )
        ],
    )
    res = run_preprocessing_pipeline(csv_path, tmp_path / "out")
    rec = res.retained_records[0]
    assert rec.data["has_loan"] is True
    assert rec.data["loan_status"] == "details_unknown"
    assert rec.data["loan_outstanding_inr"] is None
    assert rec.data["monthly_emi_inr"] is None
    assert rec.data["loan_interest_rate_pct"] == 8.65


def test_5_missing_has_loan_never_inferred_false(tmp_path: Path) -> None:
    csv_path = _write_csv(
        tmp_path / "in.csv",
        [
            _make_base_row(
                has_loan="unknown",
                loan_status="",
                loan_type="",
                loan_outstanding_inr="",
                monthly_emi_inr="",
                loan_interest_rate_pct="",
            )
        ],
    )
    res = run_preprocessing_pipeline(csv_path, tmp_path / "out")
    rec = res.retained_records[0]
    assert rec.data["has_loan"] is None
    assert rec.data["loan_status"] is None
    assert rec.data["loan_outstanding_inr"] is None
    assert rec.data["monthly_emi_inr"] is None


def test_6_explicit_has_goal_false_sets_zero_goal_amounts(tmp_path: Path) -> None:
    csv_path = _write_csv(
        tmp_path / "in.csv",
        [_make_base_row(has_goal="false", goal_target_inr="", goal_current_inr="null", goal_months_remaining="N/A")],
    )
    res = run_preprocessing_pipeline(csv_path, tmp_path / "out")
    rec = res.retained_records[0]
    assert rec.needs_review is False
    assert rec.data["goal_status"] == "no_goal"
    assert rec.data["goal_target_inr"] == 0.0
    assert rec.data["goal_current_inr"] == 0.0
    assert rec.data["goal_months_remaining"] is None
    assert rec.missingness_flags["goal_target_inr_is_missing"] is True


def test_7_has_goal_true_with_missing_values_preserves_missing_and_missing_has_goal(tmp_path: Path) -> None:
    csv_path = _write_csv(
        tmp_path / "in.csv",
        [
            _make_base_row(
                record_id="r1",
                month="2026-01",
                has_goal="true",
                goal_target_inr="unknown",
                goal_current_inr="190000",
                goal_months_remaining="",
            ),
            _make_base_row(
                record_id="r2",
                month="2026-02",
                has_goal="unknown",
                goal_target_inr="",
                goal_current_inr="",
                goal_months_remaining="",
            ),
        ],
    )
    res = run_preprocessing_pipeline(csv_path, tmp_path / "out")
    r1, r2 = res.retained_records
    assert r1.data["has_goal"] is True
    assert r1.data["goal_status"] == "details_unknown"
    assert r1.data["goal_target_inr"] is None
    assert r1.data["goal_current_inr"] == 190000.0
    assert r1.data["goal_months_remaining"] is None

    assert r2.data["has_goal"] is None
    assert r2.data["goal_status"] == "unknown"
    assert r2.data["goal_target_inr"] is None
    assert r2.data["goal_current_inr"] is None


def test_8_conflicting_loan_and_goal_rules_normalize_while_preserving_raw_audit(tmp_path: Path) -> None:
    out_dir = tmp_path / "out"
    csv_path = _write_csv(
        tmp_path / "in.csv",
        [
            # Exact Audit Item 1 case
            _make_base_row(
                record_id="loan-conflict",
                month="2026-01",
                has_loan="false",
                loan_status="complete",
                loan_type="home",
                loan_outstanding_inr="100000",
                monthly_emi_inr="5000",
                loan_interest_rate_pct="8.5",
            ),
            # Exact Audit Item 2 goal conflict
            _make_base_row(
                record_id="goal-conflict",
                month="2026-02",
                has_goal="false",
                goal_target_inr="500000",
                goal_current_inr="120000",
                goal_months_remaining="24",
            ),
            # Contradictory complete loan with zero outstanding and zero EMI
            _make_base_row(
                record_id="complete-zero-conflict",
                month="2026-03",
                has_loan="true",
                loan_status="complete",
                loan_type="vehicle",
                loan_outstanding_inr="0",
                monthly_emi_inr="0",
                loan_interest_rate_pct="9.5",
            ),
        ],
    )
    res = run_preprocessing_pipeline(csv_path, out_dir)
    assert res.report["row_reconciliation"]["retained_rows"] == 3
    assert res.report["row_reconciliation"]["needs_review_rows"] == 3
    assert res.report["validation_summary"]["error_counts_by_rule"]["contradictory_loan_details_with_has_loan_false"] == 1
    assert res.report["validation_summary"]["error_counts_by_rule"]["contradictory_goal_details_with_has_goal_false"] == 1
    assert res.report["validation_summary"]["error_counts_by_rule"]["contradictory_active_loan_with_zero_outstanding_and_emi"] == 1

    loan_row, goal_row, zero_loan_row = res.retained_records
    # Normalized fields follow explicit no-loan rule
    assert loan_row.needs_review is True
    assert loan_row.data["loan_outstanding_inr"] == 0.0
    assert loan_row.data["monthly_emi_inr"] == 0.0
    assert loan_row.data["loan_status"] == "no_loan"
    assert loan_row.data["loan_type"] == "not_applicable"
    assert loan_row.data["loan_interest_rate_pct"] is None
    # Contradictory source values preserved in raw audit columns
    assert loan_row.data["raw_loan_outstanding_inr"] == 100000.0
    assert loan_row.data["raw_monthly_emi_inr"] == 5000.0
    assert loan_row.data["raw_loan_status"] == "complete"
    assert loan_row.data["raw_loan_type"] == "home"

    # Explicit no-goal rule normalized while preserving raw goal audit values
    assert goal_row.needs_review is True
    assert goal_row.data["goal_status"] == "no_goal"
    assert goal_row.data["goal_target_inr"] == 0.0
    assert goal_row.data["goal_current_inr"] == 0.0
    assert goal_row.data["goal_months_remaining"] is None
    assert goal_row.data["raw_goal_target_inr"] == 500000.0
    assert goal_row.data["raw_goal_current_inr"] == 120000.0
    assert goal_row.data["raw_goal_months_remaining"] == 24

    assert zero_loan_row.needs_review is True
    assert any("contradictory_active_loan" in e for e in zero_loan_row.validation_errors)

    # Confirm closed-loan contradiction rule still works when configured with 'closed'
    closed_csv = _write_csv(
        tmp_path / "closed.csv",
        [
            _make_base_row(
                record_id="closed-conflict",
                has_loan="true",
                loan_status="closed",
                loan_type="vehicle",
                loan_outstanding_inr="40000",
                monthly_emi_inr="3000",
                loan_interest_rate_pct="9.5",
            )
        ],
    )
    closed_cfg = SchemaConfig(allowed_loan_statuses=("no_loan", "complete", "details_unknown", "unknown", "closed"))
    closed_res = run_preprocessing_pipeline(closed_csv, tmp_path / "out_closed", config=closed_cfg)
    assert any("contradictory_closed_loan" in e for e in closed_res.retained_records[0].validation_errors)

    # Confirm raw_* columns persisted to cleaned CSV
    cleaned_rows = _read_csv(out_dir / "cleaned_member_month.csv")
    assert all(col in cleaned_rows[0] for col in RAW_AUDIT_COLUMNS)
    assert cleaned_rows[0]["raw_loan_outstanding_inr"] == "100000.0"
    assert cleaned_rows[0]["loan_outstanding_inr"] == "0.0"


def test_9_invalid_month_values_reported(tmp_path: Path) -> None:
    csv_path = _write_csv(
        tmp_path / "in.csv",
        [
            _make_base_row(record_id="r1", month="2026-13"),
            _make_base_row(record_id="r2", month="Jan-2026"),
        ],
    )
    res = run_preprocessing_pipeline(csv_path, tmp_path / "out")
    assert res.report["row_reconciliation"]["retained_rows"] == 2
    assert res.report["row_reconciliation"]["needs_review_rows"] == 2
    for rec in res.retained_records:
        assert any(e.startswith("invalid_month_format") for e in rec.validation_errors)


def test_10_negative_financial_amounts_flagged(tmp_path: Path) -> None:
    csv_path = _write_csv(
        tmp_path / "in.csv",
        [_make_base_row(monthly_income_inr="-5000", savings_balance_inr="-100")],
    )
    res = run_preprocessing_pipeline(csv_path, tmp_path / "out")
    rec = res.retained_records[0]
    assert rec.needs_review is True
    assert any("negative_amount:monthly_income_inr" in e for e in rec.validation_errors)
    assert any("negative_amount:savings_balance_inr" in e for e in rec.validation_errors)


def test_11_duplicate_record_ids_and_duplicate_hmm_quarantined(tmp_path: Path) -> None:
    csv_path = _write_csv(
        tmp_path / "in.csv",
        [
            _make_base_row(record_id="dup-1", household_id="hh-1", member_id="m1", month="2026-01"),
            _make_base_row(record_id="dup-1", household_id="hh-1", member_id="m2", month="2026-02"),
            _make_base_row(record_id="hmm-a", household_id="hh-1", member_id="m3", month="2026-03"),
            _make_base_row(record_id="hmm-b", household_id="hh-1", member_id="m3", month="2026-03"),
            _make_base_row(record_id="unique-1", household_id="hh-1", member_id="m4", month="2026-04"),
        ],
    )
    res = run_preprocessing_pipeline(csv_path, tmp_path / "out")
    assert res.report["row_reconciliation"]["input_rows"] == 5
    assert res.report["row_reconciliation"]["quarantined_rows"] == 4
    assert res.report["row_reconciliation"]["retained_rows"] == 1
    assert res.retained_records[0].data["record_id"] == "unique-1"
    assert res.report["duplicate_conflicts"]["duplicate_record_id_count"] == 1
    assert res.report["duplicate_conflicts"]["household_member_month_duplicate_count"] == 1


def test_12_missing_essential_identifiers_quarantined(tmp_path: Path) -> None:
    csv_path = _write_csv(
        tmp_path / "in.csv",
        [
            _make_base_row(record_id="", month="2026-01"),
            _make_base_row(record_id="r2", household_id="unknown", month="2026-02"),
            _make_base_row(record_id="r3", member_id="NA", month="2026-03"),
            _make_base_row(record_id="r4", month=""),
            _make_base_row(record_id="r5", month="2026-04"),
        ],
    )
    res = run_preprocessing_pipeline(csv_path, tmp_path / "out")
    assert res.report["row_reconciliation"]["quarantined_rows"] == 4
    assert res.report["row_reconciliation"]["retained_rows"] == 1
    assert all(
        any("missing_essential_identifier" in q for q in r.quarantine_reasons)
        for r in res.quarantined_records
    )


def test_13_derived_features_missing_zero_denom_negative_goal_gap_and_expense_warning(tmp_path: Path) -> None:
    csv_path = _write_csv(
        tmp_path / "in.csv",
        [
            _make_base_row(
                record_id="r1",
                month="2026-01",
                monthly_income_inr="",
                monthly_expenses_inr="0",
                essential_expenses_inr="0",
                discretionary_expenses_inr="0",
                savings_balance_inr="50000",
                has_goal="true",
                goal_target_inr="100000",
                goal_current_inr="125000",
                goal_months_remaining="12",
            ),
            _make_base_row(
                record_id="r2",
                month="2026-02",
                monthly_expenses_inr="50000",
                essential_expenses_inr="30000",
                discretionary_expenses_inr="10000",
            ),
        ],
    )
    res = run_preprocessing_pipeline(csv_path, tmp_path / "out")
    r1, r2 = res.retained_records
    assert r1.data["monthly_surplus_inr"] is None
    assert r1.data["essential_expense_share"] is None
    assert r1.data["monthly_emi_to_income_ratio"] is None
    assert r1.data["emergency_fund_months"] is None
    assert r1.data["goal_gap_inr"] == -25000.0
    assert r1.data["goal_status"] == "overfunded"
    assert "missing_input" in r1.feature_failure_reasons["monthly_surplus_inr"]
    assert "zero_or_nonpositive_denominator" in r1.feature_failure_reasons["essential_expense_share"]
    assert res.report["derived_feature_failures"]["monthly_surplus_inr"]["total_missing"] == 1

    assert r2.data["monthly_expenses_inr"] == 50000.0
    assert any("expense_breakdown_mismatch" in w for w in r2.validation_warnings)


def test_14_private_members_excluded_from_household_shared_totals(tmp_path: Path) -> None:
    csv_path = _write_csv(
        tmp_path / "in.csv",
        [
            _make_base_row(record_id="r1", household_id="hh-1", member_id="m1", month="2026-01", is_shared_in_household="true", monthly_income_inr="90000"),
            _make_base_row(record_id="r2", household_id="hh-1", member_id="m2", month="2026-01", is_shared_in_household="false", monthly_income_inr="60000"),
        ],
    )
    res = run_preprocessing_pipeline(csv_path, tmp_path / "out")
    hh = res.household_summary_rows[0]
    assert hh["included_shared_member_count"] == 1
    assert hh["excluded_private_member_count"] == 1
    assert hh["monthly_income_inr_complete"] == 90000.0
    assert res.report["household_aggregation_summary"]["privacy_excluded_member_records"] == 1


def test_15_incomplete_shared_member_values_withhold_complete_totals(tmp_path: Path) -> None:
    csv_path = _write_csv(
        tmp_path / "in.csv",
        [
            _make_base_row(record_id="r1", household_id="hh-1", member_id="m1", month="2026-01", is_shared_in_household="true", monthly_income_inr="90000"),
            _make_base_row(record_id="r2", household_id="hh-1", member_id="m2", month="2026-01", is_shared_in_household="true", monthly_income_inr="unknown"),
        ],
    )
    res = run_preprocessing_pipeline(csv_path, tmp_path / "out")
    hh = res.household_summary_rows[0]
    assert hh["included_shared_member_count"] == 2
    assert hh["monthly_income_inr_is_complete"] is False
    assert hh["monthly_income_inr_complete"] is None
    assert hh["monthly_income_inr_partial_sum"] == 90000.0
    assert hh["monthly_income_inr_missing_member_count"] == 1
    assert hh["household_monthly_surplus_inr_complete"] is None


def test_16_missing_months_reported_without_fabricating_rows(tmp_path: Path) -> None:
    csv_path = _write_csv(
        tmp_path / "in.csv",
        [
            _make_base_row(record_id="r2", household_id="hh-1", member_id="m1", month="2026-04"),
            _make_base_row(record_id="r1", household_id="hh-1", member_id="m1", month="2026-01"),
        ],
    )
    res = run_preprocessing_pipeline(csv_path, tmp_path / "out")
    assert len(res.retained_records) == 2
    assert [r.data["month"] for r in res.retained_records] == ["2026-01", "2026-04"]
    tq = res.report["temporal_quality"]
    assert tq["total_member_missing_months"] == 2
    assert tq["member_series_with_gaps"][0]["missing_months"] == ["2026-02", "2026-03"]
    assert tq["out_of_order_member_series_count"] == 1


def test_17_exact_one_to_one_row_accounting_invariant(tmp_path: Path) -> None:
    out_dir = tmp_path / "out"
    csv_path = _write_csv(
        tmp_path / "in.csv",
        [
            _make_base_row(record_id="ok-1", household_id="hh-1", member_id="m1", month="2026-01"),
            _make_base_row(record_id="dup-1", household_id="hh-1", member_id="m2", month="2026-01"),
            _make_base_row(record_id="dup-1", household_id="hh-1", member_id="m3", month="2026-01"),
            _make_base_row(record_id="", household_id="hh-1", member_id="m4", month="2026-01"),
            _make_base_row(record_id="bad-1", household_id="hh-1", member_id="m5", month="2026-01", monthly_expenses_inr="-10"),
        ],
    )
    res = run_preprocessing_pipeline(csv_path, out_dir)
    rec = res.report["row_reconciliation"]
    assert rec["input_rows"] == 5
    assert rec["retained_rows"] == 2
    assert rec["quarantined_rows"] == 3
    assert rec["reconciled"] is True
    assert rec["exact_source_row_accounting"] is True

    cleaned_rows = _read_csv(out_dir / "cleaned_member_month.csv")
    quarantined_rows = _read_csv(out_dir / "quarantined_records.csv")
    cleaned_nums = {int(r["source_row_number"]) for r in cleaned_rows}
    quar_nums = {int(r["source_row_number"]) for r in quarantined_rows}
    assert cleaned_nums.isdisjoint(quar_nums)
    assert cleaned_nums | quar_nums == {2, 3, 4, 5, 6}


def test_18_source_csv_unchanged_and_cli_idempotent(tmp_path: Path) -> None:
    raw_csv = _write_csv(
        tmp_path / "raw_synthetic.csv",
        [_make_base_row(record_id="ok-1", month="2026-01")],
    )
    before_sha = hashlib.sha256(raw_csv.read_bytes()).hexdigest()
    out_dir_1 = tmp_path / "out1"
    out_dir_2 = tmp_path / "out2"

    assert cli_main(["--input", str(raw_csv), "--output-dir", str(out_dir_1)]) == 0
    assert cli_main(["--input", str(raw_csv), "--output-dir", str(out_dir_2)]) == 0

    after_sha = hashlib.sha256(raw_csv.read_bytes()).hexdigest()
    assert before_sha == after_sha
    assert (out_dir_1 / "cleaned_member_month.csv").read_text(encoding="utf-8") == (
        out_dir_2 / "cleaned_member_month.csv"
    ).read_text(encoding="utf-8")
    assert (out_dir_1 / "household_month_summary.csv").read_text(encoding="utf-8") == (
        out_dir_2 / "household_month_summary.csv"
    ).read_text(encoding="utf-8")
    cleaned_rows = _read_csv(out_dir_1 / "cleaned_member_month.csv")
    assert all(f"{c}_is_missing" in cleaned_rows[0] for c in FINANCIAL_COLUMNS)


def test_19_unknown_categories_flagged_and_custom_schema_configurable(tmp_path: Path) -> None:
    # Default config flags unknown category values (including unconfigured aliases like 'home_loan') without converting them
    csv_path = _write_csv(
        tmp_path / "cats.csv",
        [
            _make_base_row(
                record_id="u1",
                age_group="young_adult",
                has_loan="true",
                loan_status="paused",
                loan_type="home_loan",
                loan_outstanding_inr="50000",
                monthly_emi_inr="2000",
                loan_interest_rate_pct="9.0",
            )
        ],
    )
    res_default = run_preprocessing_pipeline(csv_path, tmp_path / "out_def")
    rec_def = res_default.retained_records[0]
    assert rec_def.needs_review is True
    assert rec_def.data["age_group"] == "young_adult"
    assert rec_def.data["loan_type"] == "home_loan"
    assert any("invalid_category:age_group" in e for e in rec_def.validation_errors)
    assert any("invalid_category:loan_status" in e for e in rec_def.validation_errors)
    assert any("invalid_category:loan_type" in e for e in rec_def.validation_errors)

    # Custom SchemaConfig explicitly accepts synthetic labels without altering application code
    custom_cfg = SchemaConfig(
        allowed_age_groups=("young_adult", "senior"),
        allowed_loan_statuses=("active", "paused", "no_loan", "details_unknown"),
        allowed_loan_types=("home_loan", "not_applicable"),
    )
    res_custom = run_preprocessing_pipeline(csv_path, tmp_path / "out_cust", config=custom_cfg)
    assert res_custom.retained_records[0].needs_review is False


def test_20_cli_handles_missing_input_malformed_csv_and_invalid_output_dir(tmp_path: Path) -> None:
    # 1. Missing input file
    assert cli_main(["--input", str(tmp_path / "nonexistent.csv"), "--output-dir", str(tmp_path / "o1")]) == 2

    # 2. Missing required columns
    bad_csv = tmp_path / "bad_header.csv"
    bad_csv.write_text("record_id,household_id\nr1,h1\n", encoding="utf-8")
    with pytest.raises(SchemaLoadError):
        run_preprocessing_pipeline(bad_csv, tmp_path / "o2")
    assert cli_main(["--input", str(bad_csv), "--output-dir", str(tmp_path / "o2")]) == 2

    # 3. Output path points to an existing regular file
    valid_csv = _write_csv(tmp_path / "ok.csv", [_make_base_row()])
    blocking_file = tmp_path / "not_a_dir.txt"
    blocking_file.write_text("block", encoding="utf-8")
    assert cli_main(["--input", str(valid_csv), "--output-dir", str(blocking_file)]) == 2


def test_21_utf8_bom_csv_explicit_unknown_loan_status_and_dataset_loan_types(tmp_path: Path) -> None:
    bom_csv = tmp_path / "bom_synthetic.csv"
    rows = [
        _make_base_row(
            record_id="r-unk",
            month="2025-01",
            has_loan="",
            loan_status="unknown",
            loan_type="",
            loan_outstanding_inr="unknown",
            monthly_emi_inr="",
            loan_interest_rate_pct="",
        ),
        _make_base_row(
            record_id="r-edu",
            month="2025-02",
            has_loan="True",
            loan_status="complete",
            loan_type="education",
            loan_outstanding_inr="200000",
            monthly_emi_inr="6000",
            loan_interest_rate_pct="9.2",
        ),
        _make_base_row(
            record_id="r-gold",
            month="2025-03",
            has_loan="True",
            loan_status="complete",
            loan_type="gold",
            loan_outstanding_inr="90000",
            monthly_emi_inr="4000",
            loan_interest_rate_pct="10.5",
        ),
        _make_base_row(
            record_id="r-pers",
            month="2025-04",
            has_loan="True",
            loan_status="complete",
            loan_type="personal",
            loan_outstanding_inr="110000",
            monthly_emi_inr="4500",
            loan_interest_rate_pct="12.0",
        ),
    ]
    with bom_csv.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=SOURCE_COLUMNS)
        writer.writeheader()
        writer.writerows(rows)

    res = run_preprocessing_pipeline(bom_csv, tmp_path / "out_bom")
    assert res.report["row_reconciliation"]["retained_rows"] == 4
    assert res.report["row_reconciliation"]["needs_review_rows"] == 0
    r_unk = res.retained_records[0]
    assert r_unk.data["has_loan"] is None
    assert r_unk.data["loan_status"] == "unknown"
    assert r_unk.data["raw_loan_status"] == "unknown"
    assert r_unk.data["loan_outstanding_inr"] is None
    assert r_unk.missingness_flags["loan_outstanding_inr_is_missing"] is True


def test_22_missing_sharing_flag_excluded_separately_from_explicit_private(tmp_path: Path) -> None:
    csv_path = _write_csv(
        tmp_path / "in.csv",
        [
            _make_base_row(record_id="r1", household_id="hh-1", member_id="m1", month="2025-01", is_shared_in_household="True", monthly_income_inr="80000"),
            _make_base_row(record_id="r2", household_id="hh-1", member_id="m2", month="2025-01", is_shared_in_household="False", monthly_income_inr="50000"),
            _make_base_row(record_id="r3", household_id="hh-1", member_id="m3", month="2025-01", is_shared_in_household="", monthly_income_inr="40000"),
        ],
    )
    res = run_preprocessing_pipeline(csv_path, tmp_path / "out")
    hh = res.household_summary_rows[0]
    assert hh["included_shared_member_count"] == 1
    assert hh["excluded_private_member_count"] == 1
    assert hh["excluded_unknown_sharing_member_count"] == 1
    assert hh["monthly_income_inr_complete"] == 80000.0
    assert res.report["household_aggregation_summary"]["privacy_excluded_member_records"] == 1
    assert res.report["household_aggregation_summary"]["unknown_sharing_excluded_member_records"] == 1
    assert res.report["household_aggregation_summary"]["total_excluded_from_shared_totals"] == 2
    r3 = [r for r in res.retained_records if r.data["record_id"] == "r3"][0]
    assert r3.data["is_shared_in_household"] is None
    assert r3.needs_review is True
