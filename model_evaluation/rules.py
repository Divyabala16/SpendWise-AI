"""Row normalization, missingness tracking, validation, loan/goal rules, and feature engineering."""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple

from model_evaluation.loader import RawLoadedRow
from model_evaluation.schema import (
    DEFAULT_SCHEMA_CONFIG,
    FINANCIAL_COLUMNS,
    MONTH_REGEX,
    SchemaConfig,
)

POSITIVE_INR_COLUMNS: Tuple[str, ...] = (
    "monthly_income_inr",
    "monthly_expenses_inr",
    "essential_expenses_inr",
    "discretionary_expenses_inr",
    "savings_balance_inr",
    "loan_outstanding_inr",
    "monthly_emi_inr",
    "recurring_bills_inr",
    "overdue_bills_inr",
    "iou_lent_inr",
    "iou_borrowed_inr",
    "goal_target_inr",
    "goal_current_inr",
)


@dataclass
class ProcessedRecord:
    """Processed member-month row retaining audit trail, missingness flags, validation, and features."""

    source_row_number: int
    data: Dict[str, Any]
    missingness_flags: Dict[str, bool]
    validation_errors: List[str] = field(default_factory=list)
    validation_warnings: List[str] = field(default_factory=list)
    feature_failure_reasons: Dict[str, str] = field(default_factory=dict)
    quarantined: bool = False
    quarantine_reasons: List[str] = field(default_factory=list)

    @property
    def needs_review(self) -> bool:
        return len(self.validation_errors) > 0

    @property
    def record_status(self) -> str:
        if self.quarantined:
            return "quarantined"
        if self.needs_review:
            return "needs_review"
        return "valid"


def _parse_bool(
    raw: Optional[str],
    col_name: str,
    errors: List[str],
    config: SchemaConfig,
) -> Optional[bool]:
    if raw is None:
        return None
    low = raw.strip().lower()
    if low in config.true_tokens:
        return True
    if low in config.false_tokens:
        return False
    errors.append(f"invalid_boolean:{col_name}={raw!r}")
    return None


def _parse_float(raw: Optional[str], col_name: str, errors: List[str]) -> Optional[float]:
    if raw is None:
        return None
    try:
        val = float(raw.replace(",", ""))
    except ValueError:
        errors.append(f"invalid_number:{col_name}={raw!r}")
        return None
    if not math.isfinite(val):
        errors.append(f"non_finite_number:{col_name}={raw!r}")
        return None
    return round(val, 4)


def _parse_int(raw: Optional[str], col_name: str, errors: List[str]) -> Optional[int]:
    if raw is None:
        return None
    cleaned = raw.replace(",", "").strip()
    try:
        fval = float(cleaned)
    except ValueError:
        errors.append(f"invalid_integer:{col_name}={raw!r}")
        return None
    if not math.isfinite(fval) or not fval.is_integer():
        errors.append(f"invalid_integer:{col_name}={raw!r}")
        return None
    return int(fval)


def is_valid_month_format(month_str: Optional[str], config: SchemaConfig = DEFAULT_SCHEMA_CONFIG) -> bool:
    if month_str is None or not MONTH_REGEX.match(month_str):
        return False
    year_num = int(month_str[:4])
    return config.min_year <= year_num <= config.max_year


def _match_allowed_category(
    raw: Optional[str],
    allowed: Tuple[str, ...],
    config: SchemaConfig,
) -> Optional[str]:
    if raw is None:
        return None
    if raw in allowed:
        return raw
    if raw in config.categorical_aliases and config.categorical_aliases[raw] in allowed:
        return config.categorical_aliases[raw]
    if not config.case_sensitive_categories:
        raw_low = raw.lower()
        for item in allowed:
            if raw_low == item.lower():
                return item
        for k, v in config.categorical_aliases.items():
            if raw_low == k.lower() and v in allowed:
                return v
    return raw


def process_row(
    raw_row: RawLoadedRow,
    config: SchemaConfig = DEFAULT_SCHEMA_CONFIG,
) -> ProcessedRecord:
    """Validate, preserve raw audit values, apply loan/goal normalization rules, and compute features."""
    raw = raw_row.raw_values
    errors: List[str] = []
    warnings: List[str] = []

    if raw_row.extra_cell_count > 0:
        errors.append(f"malformed_csv_extra_cells:count={raw_row.extra_cell_count}")

    # 1. Capture original missingness flags BEFORE applying any no-loan / no-goal rules
    missing_flags: Dict[str, bool] = {
        f"{col}_is_missing": (raw.get(col) is None) for col in FINANCIAL_COLUMNS
    }

    # 2. Parse identifiers & month
    record_id = raw.get("record_id")
    household_id = raw.get("household_id")
    member_id = raw.get("member_id")
    month_str = raw.get("month")
    month_valid = is_valid_month_format(month_str, config)
    if month_str is not None and not month_valid:
        errors.append(f"invalid_month_format:month={month_str!r}")

    # 3. Parse age_group & sharing flag (unknown categories flagged, never silently converted)
    raw_age = raw.get("age_group")
    age_group = _match_allowed_category(raw_age, config.allowed_age_groups, config)
    if age_group is None:
        errors.append("missing_required_category:age_group")
    elif age_group not in config.allowed_age_groups:
        errors.append(f"invalid_category:age_group={raw_age!r}")

    is_shared = _parse_bool(raw.get("is_shared_in_household"), "is_shared_in_household", errors, config)
    if raw.get("is_shared_in_household") is None:
        errors.append("missing_required_boolean:is_shared_in_household")

    # 4. Parse all financial numbers
    parsed_nums: Dict[str, Optional[float]] = {}
    for col in POSITIVE_INR_COLUMNS:
        val = _parse_float(raw.get(col), col, errors)
        if val is not None:
            if val < 0:
                errors.append(f"negative_amount:{col}={val}")
            elif val > config.max_inr_amount:
                errors.append(f"amount_exceeds_limit:{col}={val}")
        parsed_nums[col] = round(val, 2) if val is not None else None

    raw_interest_rate = _parse_float(raw.get("loan_interest_rate_pct"), "loan_interest_rate_pct", errors)
    if raw_interest_rate is not None and (raw_interest_rate < 0.0 or raw_interest_rate > config.max_interest_rate_pct):
        errors.append(f"out_of_range:loan_interest_rate_pct={raw_interest_rate}")

    raw_goal_months_rem = _parse_int(raw.get("goal_months_remaining"), "goal_months_remaining", errors)
    if raw_goal_months_rem is not None and (
        raw_goal_months_rem < 0 or raw_goal_months_rem > config.max_goal_months_remaining
    ):
        errors.append(f"out_of_range:goal_months_remaining={raw_goal_months_rem}")

    # Preserve raw source audit values before normalization
    raw_loan_status = _match_allowed_category(raw.get("loan_status"), config.allowed_loan_statuses, config)
    if raw_loan_status is not None and raw_loan_status not in config.allowed_loan_statuses:
        errors.append(f"invalid_category:loan_status={raw.get('loan_status')!r}")

    raw_loan_type = _match_allowed_category(raw.get("loan_type"), config.allowed_loan_types, config)
    if raw_loan_type is not None and raw_loan_type not in config.allowed_loan_types:
        errors.append(f"invalid_category:loan_type={raw.get('loan_type')!r}")

    raw_loan_outstanding = parsed_nums["loan_outstanding_inr"]
    raw_monthly_emi = parsed_nums["monthly_emi_inr"]
    raw_goal_target = parsed_nums["goal_target_inr"]
    raw_goal_current = parsed_nums["goal_current_inr"]

    # 5. Loan rules (Step 4 & Audit #1: normalize no_loan cleanly while preserving raw_* for audit)
    has_loan = _parse_bool(raw.get("has_loan"), "has_loan", errors, config)
    loan_outstanding = raw_loan_outstanding
    monthly_emi = raw_monthly_emi
    loan_status = raw_loan_status
    loan_type = raw_loan_type
    interest_rate = raw_interest_rate

    if has_loan is False:
        has_contradiction = (
            (raw_loan_outstanding is not None and raw_loan_outstanding > 0)
            or (raw_monthly_emi is not None and raw_monthly_emi > 0)
            or (raw_interest_rate is not None and raw_interest_rate > 0)
            or (raw_loan_status in ("active", "closed", "complete", "details_unknown"))
            or (raw_loan_type is not None and raw_loan_type != "not_applicable")
        )
        if has_contradiction:
            errors.append("contradictory_loan_details_with_has_loan_false")
        # Explicit no-loan normalization applied; raw source values remain preserved in raw_* columns
        loan_outstanding = 0.0
        monthly_emi = 0.0
        loan_status = "no_loan"
        loan_type = "not_applicable"
        interest_rate = None
    elif has_loan is True:
        if raw_loan_status == "no_loan":
            errors.append("contradictory_loan_status_no_loan_with_has_loan_true")
        elif raw_loan_status == "closed" and (
            (raw_loan_outstanding is not None and raw_loan_outstanding > 0)
            or (raw_monthly_emi is not None and raw_monthly_emi > 0)
        ):
            errors.append("contradictory_closed_loan_with_nonzero_balance_or_emi")
        elif raw_loan_status in ("active", "complete") and raw_loan_outstanding == 0.0 and raw_monthly_emi == 0.0:
            errors.append("contradictory_active_loan_with_zero_outstanding_and_emi")
        elif raw_loan_outstanding == 0.0 and raw_monthly_emi is not None and raw_monthly_emi > 0.0:
            warnings.append("zero_loan_outstanding_with_positive_emi")

        loan_details_missing = any(
            v is None for v in (loan_type, loan_outstanding, monthly_emi, interest_rate)
        ) or loan_type == "not_applicable"
        if loan_details_missing and raw_loan_status != "no_loan":
            loan_status = "details_unknown"
        elif loan_status is None:
            loan_status = "details_unknown"
    else:
        if (
            (raw_loan_outstanding is not None and raw_loan_outstanding > 0)
            or (raw_monthly_emi is not None and raw_monthly_emi > 0)
            or (raw_loan_status in ("active", "closed", "complete", "details_unknown"))
        ):
            errors.append("missing_has_loan_with_loan_details_present")

    # 6. Goal rules (Step 4 & Audit #2: normalize no_goal cleanly while preserving raw_* for audit)
    has_goal = _parse_bool(raw.get("has_goal"), "has_goal", errors, config)
    goal_target = raw_goal_target
    goal_current = raw_goal_current
    goal_months_rem = raw_goal_months_rem
    goal_status: str

    if has_goal is False:
        has_goal_contradiction = (
            (raw_goal_target is not None and raw_goal_target > 0)
            or (raw_goal_current is not None and raw_goal_current > 0)
            or (raw_goal_months_rem is not None and raw_goal_months_rem > 0)
        )
        if has_goal_contradiction:
            errors.append("contradictory_goal_details_with_has_goal_false")
        goal_target = 0.0
        goal_current = 0.0
        goal_months_rem = None
        goal_status = "no_goal"
    elif has_goal is True:
        if goal_target is None or goal_current is None or goal_months_rem is None:
            goal_status = "details_unknown"
        elif goal_target == 0.0:
            warnings.append("active_goal_has_zero_target")
            goal_status = "overfunded" if goal_current > 0.0 else "active_goal"
        elif goal_current > goal_target:
            goal_status = "overfunded"
        else:
            goal_status = "active_goal"
    else:
        if (raw_goal_target is not None and raw_goal_target > 0) or (
            raw_goal_current is not None and raw_goal_current > 0
        ):
            errors.append("missing_has_goal_with_goal_details_present")
        goal_status = "unknown"

    # 7. Expense breakdown reconciliation warning (Step 6 - never alter amounts)
    total_exp = parsed_nums["monthly_expenses_inr"]
    ess_exp = parsed_nums["essential_expenses_inr"]
    disc_exp = parsed_nums["discretionary_expenses_inr"]
    if total_exp is not None and ess_exp is not None and disc_exp is not None:
        if abs((ess_exp + disc_exp) - total_exp) > config.expense_reconciliation_tolerance_inr:
            warnings.append(
                f"expense_breakdown_mismatch:essential({ess_exp})+discretionary({disc_exp})!=total({total_exp})"
            )
    if total_exp is not None and ess_exp is not None and ess_exp > total_exp + config.expense_reconciliation_tolerance_inr:
        warnings.append(f"essential_exceeds_total_expenses:{ess_exp}>{total_exp}")
    if total_exp is not None and disc_exp is not None and disc_exp > total_exp + config.expense_reconciliation_tolerance_inr:
        warnings.append(f"discretionary_exceeds_total_expenses:{disc_exp}>{total_exp}")

    # 8. Feature engineering (Step 6 - never impute; preserve negative goal_gap_inr)
    income = parsed_nums["monthly_income_inr"]
    savings = parsed_nums["savings_balance_inr"]
    feature_failures: Dict[str, str] = {}

    monthly_surplus: Optional[float] = None
    if income is None or total_exp is None:
        missing_parts = [p for p, v in (("monthly_income_inr", income), ("monthly_expenses_inr", total_exp)) if v is None]
        feature_failures["monthly_surplus_inr"] = f"missing_input:{'+'.join(missing_parts)}"
    else:
        monthly_surplus = round(income - total_exp, 2)

    essential_share: Optional[float] = None
    if ess_exp is None or total_exp is None:
        missing_parts = [p for p, v in (("essential_expenses_inr", ess_exp), ("monthly_expenses_inr", total_exp)) if v is None]
        feature_failures["essential_expense_share"] = f"missing_input:{'+'.join(missing_parts)}"
    elif total_exp <= 0:
        feature_failures["essential_expense_share"] = "zero_or_nonpositive_denominator:monthly_expenses_inr"
    else:
        essential_share = round(ess_exp / total_exp, 6)

    emi_to_income: Optional[float] = None
    if monthly_emi is None or income is None:
        missing_parts = [p for p, v in (("monthly_emi_inr", monthly_emi), ("monthly_income_inr", income)) if v is None]
        feature_failures["monthly_emi_to_income_ratio"] = f"missing_input:{'+'.join(missing_parts)}"
    elif income <= 0:
        feature_failures["monthly_emi_to_income_ratio"] = "zero_or_nonpositive_denominator:monthly_income_inr"
    else:
        emi_to_income = round(monthly_emi / income, 6)

    goal_gap: Optional[float] = None
    if goal_target is None or goal_current is None:
        missing_parts = [p for p, v in (("goal_target_inr", goal_target), ("goal_current_inr", goal_current)) if v is None]
        feature_failures["goal_gap_inr"] = f"missing_input:{'+'.join(missing_parts)}"
    else:
        goal_gap = round(goal_target - goal_current, 2)

    emergency_months: Optional[float] = None
    if savings is None or ess_exp is None:
        missing_parts = [p for p, v in (("savings_balance_inr", savings), ("essential_expenses_inr", ess_exp)) if v is None]
        feature_failures["emergency_fund_months"] = f"missing_input:{'+'.join(missing_parts)}"
    elif ess_exp <= 0:
        feature_failures["emergency_fund_months"] = "zero_or_nonpositive_denominator:essential_expenses_inr"
    else:
        emergency_months = round(savings / ess_exp, 2)

    cleaned_data: Dict[str, Any] = {
        "source_row_number": raw_row.source_row_number,
        "record_id": record_id,
        "household_id": household_id,
        "member_id": member_id,
        "month": month_str,
        "age_group": age_group,
        "is_shared_in_household": is_shared,
        "monthly_income_inr": income,
        "monthly_expenses_inr": total_exp,
        "essential_expenses_inr": ess_exp,
        "discretionary_expenses_inr": disc_exp,
        "savings_balance_inr": savings,
        "has_loan": has_loan,
        "loan_status": loan_status,
        "loan_type": loan_type,
        "loan_outstanding_inr": loan_outstanding,
        "monthly_emi_inr": monthly_emi,
        "loan_interest_rate_pct": interest_rate,
        "raw_loan_status": raw.get("loan_status"),
        "raw_loan_type": raw.get("loan_type"),
        "raw_loan_outstanding_inr": raw_loan_outstanding,
        "raw_monthly_emi_inr": raw_monthly_emi,
        "raw_loan_interest_rate_pct": raw_interest_rate,
        "recurring_bills_inr": parsed_nums["recurring_bills_inr"],
        "overdue_bills_inr": parsed_nums["overdue_bills_inr"],
        "iou_lent_inr": parsed_nums["iou_lent_inr"],
        "iou_borrowed_inr": parsed_nums["iou_borrowed_inr"],
        "has_goal": has_goal,
        "goal_status": goal_status,
        "goal_target_inr": goal_target,
        "goal_current_inr": goal_current,
        "goal_months_remaining": goal_months_rem,
        "raw_goal_target_inr": raw_goal_target,
        "raw_goal_current_inr": raw_goal_current,
        "raw_goal_months_remaining": raw_goal_months_rem,
        "monthly_surplus_inr": monthly_surplus,
        "essential_expense_share": essential_share,
        "monthly_emi_to_income_ratio": emi_to_income,
        "goal_gap_inr": goal_gap,
        "emergency_fund_months": emergency_months,
        "derived_feature_failure_reasons": "; ".join(f"{k}={v}" for k, v in feature_failures.items()),
    }

    return ProcessedRecord(
        source_row_number=raw_row.source_row_number,
        data=cleaned_data,
        missingness_flags=missing_flags,
        validation_errors=errors,
        validation_warnings=warnings,
        feature_failure_reasons=feature_failures,
    )
