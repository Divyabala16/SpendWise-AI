"""Central schema contract and configurable validation bounds for SpendWise AI synthetic data."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import FrozenSet, Tuple

# Exact 25 required source CSV columns (order preserved)
SOURCE_COLUMNS: Tuple[str, ...] = (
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
    "goal_target_inr",
    "goal_current_inr",
    "goal_months_remaining",
)

ESSENTIAL_IDENTIFIER_COLUMNS: Tuple[str, ...] = (
    "record_id",
    "household_id",
    "member_id",
    "month",
)

# Financial numeric columns that receive original-missingness indicator columns
FINANCIAL_COLUMNS: Tuple[str, ...] = (
    "monthly_income_inr",
    "monthly_expenses_inr",
    "essential_expenses_inr",
    "discretionary_expenses_inr",
    "savings_balance_inr",
    "loan_outstanding_inr",
    "monthly_emi_inr",
    "loan_interest_rate_pct",
    "recurring_bills_inr",
    "overdue_bills_inr",
    "iou_lent_inr",
    "iou_borrowed_inr",
    "goal_target_inr",
    "goal_current_inr",
)

# Additive INR fields aggregated at household_id + month level
HOUSEHOLD_SUM_COLUMNS: Tuple[str, ...] = (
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

DERIVED_FEATURE_COLUMNS: Tuple[str, ...] = (
    "monthly_surplus_inr",
    "essential_expense_share",
    "monthly_emi_to_income_ratio",
    "goal_gap_inr",
    "emergency_fund_months",
)

RAW_AUDIT_COLUMNS: Tuple[str, ...] = (
    "raw_loan_status",
    "raw_loan_type",
    "raw_loan_outstanding_inr",
    "raw_monthly_emi_inr",
    "raw_loan_interest_rate_pct",
    "raw_goal_target_inr",
    "raw_goal_current_inr",
    "raw_goal_months_remaining",
)

# Exact tokens treated as missing (case-insensitive after whitespace trim)
MISSING_TOKENS: FrozenSet[str] = frozenset({"", "null", "na", "n/a", "unknown"})

MONTH_REGEX = re.compile(r"^\d{4}-(0[1-9]|1[0-2])$")


@dataclass(frozen=True)
class SchemaConfig:
    """Configurable accepted categories and numeric bounds aligned with the synthetic dataset schema."""

    allowed_age_groups: Tuple[str, ...] = ("child", "adult", "senior")
    allowed_loan_statuses: Tuple[str, ...] = ("no_loan", "complete", "details_unknown", "unknown")
    allowed_loan_types: Tuple[str, ...] = (
        "education",
        "home",
        "gold",
        "vehicle",
        "personal",
        "not_applicable",
    )
    true_tokens: Tuple[str, ...] = ("true", "1", "yes", "y")
    false_tokens: Tuple[str, ...] = ("false", "0", "no", "n")
    case_sensitive_categories: bool = False
    min_year: int = 2000
    max_year: int = 2035
    max_interest_rate_pct: float = 60.0
    max_goal_months_remaining: int = 600
    max_inr_amount: float = 1_000_000_000.0
    expense_reconciliation_tolerance_inr: float = 1.0
    strict_unexpected_columns: bool = False
    # Opt-in explicit category aliases; empty by default so unknown labels are flagged rather than silently mapped
    categorical_aliases: dict = field(default_factory=dict)


DEFAULT_SCHEMA_CONFIG = SchemaConfig()
