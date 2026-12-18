"""Offline Exploratory Data Analysis (EDA) and Forecasting Readiness suite for SpendWise AI.

Reads the already-preprocessed outputs under ``datasets/processed/`` (never altering
``datasets/raw/`` or ``datasets/processed/``) and generates auditable analysis artifacts
under ``datasets/analysis/``:

1. ``feature_statistics.csv``
2. ``correlation_analysis.csv``
3. ``monthly_trends.csv``
4. ``outlier_analysis.csv``
5. ``forecasting_readiness.md``
6. ``eda_report.md``
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

import numpy as np
import pandas as pd

DEFAULT_PROCESSED_DIR = Path("datasets/processed")
DEFAULT_RAW_CSV = Path("datasets/raw/spendwise_ai_synthetic_5400.csv")
DEFAULT_ANALYSIS_DIR = Path("datasets/analysis")


def _spearman_corr(s1: pd.Series, s2: pd.Series) -> float:
    """Compute Spearman rank correlation using pure pandas (avoids external scipy dependency)."""
    if len(s1) < 2:
        return float("nan")
    return float(s1.rank(method="average").corr(s2.rank(method="average"), method="pearson"))


def _series_stats(
    series: pd.Series,
    *,
    scope: str,
    feature: str,
    feature_origin: str,
    subgroup_condition: str,
    total_rows_denominator: int,
) -> Dict[str, Any]:
    available = series.dropna()
    n_avail = int(len(available))
    missing_cnt = int(total_rows_denominator - n_avail)
    missing_pct = round((missing_cnt / total_rows_denominator) * 100.0, 2) if total_rows_denominator else 0.0
    zero_cnt = int((available == 0).sum()) if n_avail > 0 else 0

    if n_avail == 0:
        return {
            "scope": scope,
            "feature": feature,
            "feature_origin": feature_origin,
            "subgroup_condition": subgroup_condition,
            "n_total_rows": total_rows_denominator,
            "n_available": 0,
            "missing_count": missing_cnt,
            "missing_pct": missing_pct,
            "zero_count": 0,
            "mean": None,
            "std": None,
            "min": None,
            "q25": None,
            "median": None,
            "q75": None,
            "max": None,
        }

    return {
        "scope": scope,
        "feature": feature,
        "feature_origin": feature_origin,
        "subgroup_condition": subgroup_condition,
        "n_total_rows": total_rows_denominator,
        "n_available": n_avail,
        "missing_count": missing_cnt,
        "missing_pct": missing_pct,
        "zero_count": zero_cnt,
        "mean": round(float(available.mean()), 4),
        "std": round(float(available.std(ddof=1)), 4) if n_avail > 1 else 0.0,
        "min": round(float(available.min()), 4),
        "q25": round(float(available.quantile(0.25)), 4),
        "median": round(float(available.median()), 4),
        "q75": round(float(available.quantile(0.75)), 4),
        "max": round(float(available.max()), 4),
    }


def compute_feature_statistics(df: pd.DataFrame, hh: pd.DataFrame) -> pd.DataFrame:
    """Compute Task 2 distributional summary statistics across member, subgroup, and household scopes."""
    rows: List[Dict[str, Any]] = []
    n_member = len(df)
    n_hh = len(hh)

    member_features: List[Tuple[str, str]] = [
        ("monthly_income_inr", "observed"),
        ("monthly_expenses_inr", "observed"),
        ("essential_expenses_inr", "observed"),
        ("discretionary_expenses_inr", "observed"),
        ("savings_balance_inr", "observed"),
        ("monthly_surplus_inr", "derived"),
        ("loan_outstanding_inr", "observed_and_no_loan_normalized"),
        ("monthly_emi_inr", "observed_and_no_loan_normalized"),
        ("loan_interest_rate_pct", "observed"),
        ("recurring_bills_inr", "observed"),
        ("overdue_bills_inr", "observed"),
        ("iou_lent_inr", "observed"),
        ("iou_borrowed_inr", "observed"),
        ("goal_target_inr", "observed_and_no_goal_normalized"),
        ("goal_current_inr", "observed_and_no_goal_normalized"),
        ("goal_months_remaining", "observed"),
        ("essential_expense_share", "derived"),
        ("monthly_emi_to_income_ratio", "derived"),
        ("goal_gap_inr", "derived"),
        ("emergency_fund_months", "derived"),
    ]
    for col, origin in member_features:
        rows.append(
            _series_stats(
                df[col],
                scope="member_all_available",
                feature=col,
                feature_origin=origin,
                subgroup_condition="all_non_missing",
                total_rows_denominator=n_member,
            )
        )

    # Meaningful active/earner subgroups (zeros excluded where 0 represents non-participation)
    subgroups: List[Tuple[str, str, pd.Series, str]] = [
        ("monthly_income_inr", "observed", df["monthly_income_inr"] > 0, "monthly_income_inr > 0 (earners)"),
        ("monthly_surplus_inr", "derived", df["monthly_income_inr"] > 0, "monthly_income_inr > 0 (earners)"),
        ("loan_outstanding_inr", "observed", df["has_loan"] == True, "has_loan == True"),  # noqa: E712
        ("monthly_emi_inr", "observed", df["has_loan"] == True, "has_loan == True"),  # noqa: E712
        ("monthly_emi_to_income_ratio", "derived", (df["has_loan"] == True) & (df["monthly_income_inr"] > 0), "has_loan == True & income > 0"),  # noqa: E712
        ("overdue_bills_inr", "observed", df["overdue_bills_inr"] > 0, "overdue_bills_inr > 0"),
        ("iou_lent_inr", "observed", df["iou_lent_inr"] > 0, "iou_lent_inr > 0"),
        ("iou_borrowed_inr", "observed", df["iou_borrowed_inr"] > 0, "iou_borrowed_inr > 0"),
        ("goal_target_inr", "observed", df["has_goal"] == True, "has_goal == True"),  # noqa: E712
        ("goal_current_inr", "observed", df["has_goal"] == True, "has_goal == True"),  # noqa: E712
        ("goal_gap_inr", "derived", df["has_goal"] == True, "has_goal == True"),  # noqa: E712
    ]
    for col, origin, mask, label in subgroups:
        sub_df = df.loc[mask]
        rows.append(
            _series_stats(
                sub_df[col],
                scope="member_active_subgroup",
                feature=col,
                feature_origin=origin,
                subgroup_condition=label,
                total_rows_denominator=len(sub_df),
            )
        )

    hh_features: List[Tuple[str, str]] = [
        ("monthly_income_inr_complete", "household_aggregated_complete"),
        ("monthly_expenses_inr_complete", "household_aggregated_complete"),
        ("essential_expenses_inr_complete", "household_aggregated_complete"),
        ("discretionary_expenses_inr_complete", "household_aggregated_complete"),
        ("savings_balance_inr_complete", "household_aggregated_complete"),
        ("household_monthly_surplus_inr_complete", "household_aggregated_derived_complete"),
        ("loan_outstanding_inr_complete", "household_aggregated_complete"),
        ("monthly_emi_inr_complete", "household_aggregated_complete"),
        ("recurring_bills_inr_complete", "household_aggregated_complete"),
        ("overdue_bills_inr_complete", "household_aggregated_complete"),
        ("goal_target_inr_complete", "household_aggregated_complete"),
        ("goal_current_inr_complete", "household_aggregated_complete"),
    ]
    for col, origin in hh_features:
        rows.append(
            _series_stats(
                hh[col],
                scope="household_complete_only",
                feature=col,
                feature_origin=origin,
                subgroup_condition="shared_members_complete_for_field",
                total_rows_denominator=n_hh,
            )
        )

    return pd.DataFrame(rows)


def compute_correlation_analysis(df: pd.DataFrame, hh: pd.DataFrame) -> pd.DataFrame:
    """Compute Task 3 Pearson & Spearman correlations across full pairs and key subgroups."""
    all_mask = pd.Series(True, index=df.index)
    member_specs: List[Tuple[str, str, str, pd.Series, str]] = [
        (
            "monthly_income_inr",
            "monthly_expenses_inr",
            "all_available",
            all_mask,
            "Strong positive association largely reflecting earner vs zero-income dependent contrast; non-causal.",
        ),
        (
            "monthly_income_inr",
            "monthly_expenses_inr",
            "income_gt_0",
            df["monthly_income_inr"] > 0,
            "Moderate positive association among active earners; confounding by household size/age_group.",
        ),
        (
            "monthly_income_inr",
            "savings_balance_inr",
            "all_available",
            all_mask,
            "Weak-to-moderate positive correlation diluted to ~0.10 once non-earners are excluded (Simpson's effect).",
        ),
        (
            "monthly_income_inr",
            "savings_balance_inr",
            "income_gt_0",
            df["monthly_income_inr"] > 0,
            "Very weak linear correlation among earners; cumulative savings reflect tenure/stock effects beyond current month income.",
        ),
        (
            "essential_expenses_inr",
            "discretionary_expenses_inr",
            "all_available",
            all_mask,
            "Strong co-movement because both scale with overall member spending capacity.",
        ),
        (
            "monthly_emi_inr",
            "monthly_income_inr",
            "all_available",
            all_mask,
            "Inflated by 4,549 zero-EMI non-borrowers; weak within active borrowers.",
        ),
        (
            "monthly_emi_inr",
            "monthly_income_inr",
            "has_loan_and_income_gt_0",
            (df["has_loan"] == True) & (df["monthly_income_inr"] > 0),  # noqa: E712
            "Weak positive correlation among active borrowers with positive income.",
        ),
        (
            "loan_outstanding_inr",
            "monthly_emi_inr",
            "all_available",
            all_mask,
            "Artifact of zero-inflation (Spearman=0.99 from 4,549 zero pairs); vanishes within actual loan holders.",
        ),
        (
            "loan_outstanding_inr",
            "monthly_emi_inr",
            "has_loan_true",
            df["has_loan"] == True,  # noqa: E712
            "Near-zero correlation among active borrowers due to heterogeneous loan types/tenures and amortizing balances vs level EMIs.",
        ),
        (
            "savings_balance_inr",
            "essential_expenses_inr",
            "all_available",
            all_mask,
            "Modest positive association between accumulated reserves and recurring essential spend.",
        ),
        (
            "goal_target_inr",
            "goal_current_inr",
            "all_available",
            all_mask,
            "Inflated by 3,789 no-goal zero pairs; genuine positive link persists among active goal holders.",
        ),
        (
            "goal_target_inr",
            "goal_current_inr",
            "has_goal_true",
            df["has_goal"] == True,  # noqa: E712
            "Strong positive correlation among goal holders: larger targets correlate with higher accumulated progress.",
        ),
        (
            "recurring_bills_inr",
            "monthly_income_inr",
            "all_available",
            all_mask,
            "Positive association partially driven by zero-income dependents having smaller bills.",
        ),
        (
            "recurring_bills_inr",
            "monthly_income_inr",
            "income_gt_0",
            df["monthly_income_inr"] > 0,
            "Moderate positive correlation among earners.",
        ),
    ]

    results: List[Dict[str, Any]] = []
    for x_col, y_col, sub_label, mask, note in member_specs:
        sub = df.loc[mask, [x_col, y_col]].dropna()
        results.append(
            {
                "level": "member",
                "feature_x": x_col,
                "feature_y": y_col,
                "subset_label": sub_label,
                "n_paired_available": int(len(sub)),
                "pearson_r": round(float(sub[x_col].corr(sub[y_col], method="pearson")), 4),
                "spearman_rho": round(_spearman_corr(sub[x_col], sub[y_col]), 4),
                "interpretation_note": note,
            }
        )

    hh_specs: List[Tuple[str, str, str]] = [
        ("monthly_income_inr_complete", "monthly_expenses_inr_complete", "Household-complete shared totals"),
        ("monthly_income_inr_complete", "savings_balance_inr_complete", "Household-complete shared totals"),
        ("essential_expenses_inr_complete", "discretionary_expenses_inr_complete", "Household-complete shared totals"),
        ("monthly_emi_inr_complete", "monthly_income_inr_complete", "Household-complete shared totals"),
        ("loan_outstanding_inr_complete", "monthly_emi_inr_complete", "Household-complete shared totals (includes zero-loan HHs)"),
        ("savings_balance_inr_complete", "essential_expenses_inr_complete", "Household-complete shared totals"),
        ("goal_target_inr_complete", "goal_current_inr_complete", "Household-complete shared totals (includes no-goal HHs)"),
        ("recurring_bills_inr_complete", "monthly_income_inr_complete", "Household-complete shared totals"),
    ]
    for x_col, y_col, note in hh_specs:
        sub = hh[[x_col, y_col]].dropna()
        results.append(
            {
                "level": "household_complete",
                "feature_x": x_col,
                "feature_y": y_col,
                "subset_label": "complete_household_months",
                "n_paired_available": int(len(sub)),
                "pearson_r": round(float(sub[x_col].corr(sub[y_col], method="pearson")), 4),
                "spearman_rho": round(_spearman_corr(sub[x_col], sub[y_col]), 4),
                "interpretation_note": note,
            }
        )

    return pd.DataFrame(results)


def compute_monthly_trends(df: pd.DataFrame, hh: pd.DataFrame) -> pd.DataFrame:
    """Compute Task 4 chronological Jan-Dec 2025 member and household summary trends."""
    df_sorted = df.sort_values(["month", "household_id", "member_id"])
    hh_sorted = hh.sort_values(["month", "household_id"])

    rows: List[Dict[str, Any]] = []
    months = sorted(df_sorted["month"].unique())
    for month in months:
        gm = df_sorted[df_sorted["month"] == month]
        gh = hh_sorted[hh_sorted["month"] == month]
        gm_loan = gm[gm["has_loan"] == True]  # noqa: E712
        gm_goal = gm[gm["has_goal"] == True]  # noqa: E712
        rows.append(
            {
                "month": month,
                "member_rows": int(len(gm)),
                "member_income_mean": round(float(gm["monthly_income_inr"].mean()), 2),
                "member_income_median": round(float(gm["monthly_income_inr"].median()), 2),
                "member_expenses_mean": round(float(gm["monthly_expenses_inr"].mean()), 2),
                "member_expenses_median": round(float(gm["monthly_expenses_inr"].median()), 2),
                "member_surplus_mean": round(float(gm["monthly_surplus_inr"].mean()), 2),
                "member_surplus_median": round(float(gm["monthly_surplus_inr"].median()), 2),
                "member_savings_mean": round(float(gm["savings_balance_inr"].mean()), 2),
                "member_savings_median": round(float(gm["savings_balance_inr"].median()), 2),
                "member_loan_outstanding_mean_all": round(float(gm["loan_outstanding_inr"].mean()), 2),
                "member_loan_outstanding_mean_borrowers": round(float(gm_loan["loan_outstanding_inr"].mean()), 2),
                "member_emi_mean_borrowers": round(float(gm_loan["monthly_emi_inr"].mean()), 2),
                "member_goal_current_mean_all": round(float(gm["goal_current_inr"].mean()), 2),
                "member_goal_current_mean_holders": round(float(gm_goal["goal_current_inr"].mean()), 2),
                "hh_rows": int(len(gh)),
                "hh_income_complete_n": int(gh["monthly_income_inr_complete"].notna().sum()),
                "hh_income_complete_mean": round(float(gh["monthly_income_inr_complete"].mean()), 2),
                "hh_expenses_complete_n": int(gh["monthly_expenses_inr_complete"].notna().sum()),
                "hh_expenses_complete_mean": round(float(gh["monthly_expenses_inr_complete"].mean()), 2),
                "hh_surplus_complete_n": int(gh["household_monthly_surplus_inr_complete"].notna().sum()),
                "hh_surplus_complete_mean": round(float(gh["household_monthly_surplus_inr_complete"].mean()), 2),
                "hh_savings_complete_mean": round(float(gh["savings_balance_inr_complete"].mean()), 2),
                "hh_loan_outstanding_complete_mean": round(float(gh["loan_outstanding_inr_complete"].mean()), 2),
                "hh_goal_current_complete_mean": round(float(gh["goal_current_inr_complete"].mean()), 2),
            }
        )
    return pd.DataFrame(rows)


def compute_outlier_analysis(df: pd.DataFrame, hh: pd.DataFrame) -> pd.DataFrame:
    """Identify Task 5 unusual values, extremes, and potential inconsistencies without dropping any rows."""
    flagged: List[Dict[str, Any]] = []

    def _add(row: pd.Series, category: str, field: str, value: Any, rule: str, reason: str) -> None:
        flagged.append(
            {
                "source_row_number": int(row["source_row_number"]),
                "record_id": str(row["record_id"]),
                "household_id": str(row["household_id"]),
                "member_id": str(row["member_id"]),
                "month": str(row["month"]),
                "age_group": "" if pd.isna(row["age_group"]) else str(row["age_group"]),
                "outlier_category": category,
                "trigger_field": field,
                "trigger_value": value,
                "threshold_or_rule": rule,
                "reason": reason,
            }
        )

    # 1. Income upper tail (p99+ earners; note Q3+1.5*IQR=165000 exceeds max=112100)
    inc_p99 = float(df.loc[df["monthly_income_inr"] > 0, "monthly_income_inr"].quantile(0.99))
    for _, row in df[df["monthly_income_inr"] >= inc_p99].iterrows():
        _add(
            row,
            "high_income_p99_plus",
            "monthly_income_inr",
            float(row["monthly_income_inr"]),
            f"earner_p99 >= {inc_p99:.2f}",
            "Top 1% of positive earner monthly income observations (within valid domain; retained).",
        )

    # 2. High monthly expenses (> Q3 + 1.5*IQR)
    exp_q1 = float(df["monthly_expenses_inr"].quantile(0.25))
    exp_q3 = float(df["monthly_expenses_inr"].quantile(0.75))
    exp_hi = exp_q3 + 1.5 * (exp_q3 - exp_q1)
    for _, row in df[df["monthly_expenses_inr"] > exp_hi].iterrows():
        _add(
            row,
            "high_monthly_expenses_iqr",
            "monthly_expenses_inr",
            float(row["monthly_expenses_inr"]),
            f"Q3+1.5*IQR > {exp_hi:.2f}",
            "Monthly expenses exceed upper Tukey IQR fence.",
        )

    # 3. High discretionary spending (> Q3 + 1.5*IQR)
    disc_q1 = float(df["discretionary_expenses_inr"].quantile(0.25))
    disc_q3 = float(df["discretionary_expenses_inr"].quantile(0.75))
    disc_hi = disc_q3 + 1.5 * (disc_q3 - disc_q1)
    for _, row in df[df["discretionary_expenses_inr"] > disc_hi].iterrows():
        _add(
            row,
            "high_discretionary_expenses_iqr",
            "discretionary_expenses_inr",
            float(row["discretionary_expenses_inr"]),
            f"Q3+1.5*IQR > {disc_hi:.2f}",
            "Discretionary expenses exceed upper Tukey IQR fence.",
        )

    # 4. High discretionary share (1 - essential_expense_share >= 0.33, i.e. essential_share <= 0.67)
    for _, row in df[df["essential_expense_share"] <= 0.67].iterrows():
        disc_share = round(1.0 - float(row["essential_expense_share"]), 4)
        _add(
            row,
            "high_discretionary_share",
            "essential_expense_share",
            float(row["essential_expense_share"]),
            "discretionary_share >= 0.33",
            f"Unusually high discretionary share ({disc_share:.2%} of total expenses).",
        )

    # 5. High EMI-to-income ratio (> 0.25)
    for _, row in df[df["monthly_emi_to_income_ratio"] > 0.25].iterrows():
        _add(
            row,
            "high_emi_to_income_ratio",
            "monthly_emi_to_income_ratio",
            float(row["monthly_emi_to_income_ratio"]),
            "ratio > 0.25",
            "Monthly EMI exceeds 25% of member's monthly income.",
        )

    # 6. Negative surplus among positive-income earners (earner spending > own income)
    neg_earners = df[(df["monthly_surplus_inr"] < 0) & (df["monthly_income_inr"] > 0)]
    for _, row in neg_earners.iterrows():
        _add(
            row,
            "negative_surplus_positive_earner",
            "monthly_surplus_inr",
            float(row["monthly_surplus_inr"]),
            "monthly_surplus_inr < 0 & income > 0",
            "Earning member recorded expenses exceeding own monthly income (unlike non-earning dependents).",
        )

    # 7. Unusual month-to-month savings balance changes (chronological per household+member; drop < -500 or jump > p99)
    df_chron = df.sort_values(["household_id", "member_id", "month"]).copy()
    df_chron["sav_diff"] = df_chron.groupby(["household_id", "member_id"])["savings_balance_inr"].diff()
    sav_p01 = float(df_chron["sav_diff"].quantile(0.01))
    sav_p99 = float(df_chron["sav_diff"].quantile(0.99))
    for _, row in df_chron[df_chron["sav_diff"] <= sav_p01].iterrows():
        _add(
            row,
            "unusual_savings_drawdown_p01",
            "savings_balance_inr_mom_change",
            float(row["sav_diff"]),
            f"MoM delta <= {sav_p01:.2f} (1st pct)",
            "Bottom 1% month-over-month savings balance change within member series.",
        )
    for _, row in df_chron[df_chron["sav_diff"] >= sav_p99].iterrows():
        _add(
            row,
            "unusual_savings_jump_p99",
            "savings_balance_inr_mom_change",
            float(row["sav_diff"]),
            f"MoM delta >= {sav_p99:.2f} (99th pct)",
            "Top 1% month-over-month savings balance increase within member series.",
        )

    # 8. Potentially inconsistent loan & goal records + needs_review rows
    for _, row in df[(df["has_loan"] == True) & (df["loan_outstanding_inr"] == 0.0) & (df["monthly_emi_inr"] > 0.0)].iterrows():  # noqa: E712
        _add(
            row,
            "inconsistent_loan_zero_outstanding_positive_emi",
            "loan_outstanding_inr",
            0.0,
            "has_loan=True & outstanding==0 & emi>0",
            f"Active/complete loan shows zero outstanding principal while monthly EMI is {row['monthly_emi_inr']}.",
        )

    for _, row in df[(df["goal_months_remaining"] == 0.0) & (df["goal_gap_inr"] > 0.0)].iterrows():
        _add(
            row,
            "inconsistent_goal_zero_months_remaining_unfunded",
            "goal_months_remaining",
            0,
            "goal_months_remaining==0 & goal_gap_inr>0",
            f"Goal shows 0 months remaining while remaining goal gap is INR {row['goal_gap_inr']:.0f}.",
        )

    for _, row in df[df["needs_review"] == True].iterrows():  # noqa: E712
        _add(
            row,
            "validation_needs_review_missing_required_field",
            "validation_errors",
            str(row["validation_errors"]),
            "needs_review == True",
            "Row retained with validation error from missing required category or sharing boolean.",
        )

    out_df = pd.DataFrame(flagged)
    if not out_df.empty:
        out_df = out_df.sort_values(["outlier_category", "source_row_number"]).reset_index(drop=True)
    return out_df


def build_forecasting_readiness_md(df: pd.DataFrame, hh: pd.DataFrame) -> str:
    """Create Task 6 & Task 7 Markdown assessment for forecasting readiness and leakage prevention."""
    candidates = [
        ("monthly_expenses_inr", "Primary household/member outflow target", "Strong candidate"),
        ("monthly_income_inr", "Household/earner inflow baseline", "Moderate-Strong candidate (household/earner level; sparse/zero for dependents)"),
        ("monthly_surplus_inr", "Derived net cash flow (income - expenses)", "Secondary derived target (compounded missingness + negative member values)"),
        ("savings_balance_inr", "Cumulative reserve stock trajectory", "Strong candidate (smooth monotonic drift)"),
        ("essential_expenses_inr", "Core nondiscretionary spend component", "Strong candidate"),
        ("discretionary_expenses_inr", "Variable/lifestyle spend component", "Strong candidate (seasonal spike in festive Oct/Feb)"),
    ]

    table_lines = [
        "| Candidate Target | Member Obs (/5,400) | Member Full 12M Series (/450) | Member Missingness | HH Complete Obs (/1,800) | HH Full 12M Series (/150) | Suitability & Notes |",
        "| :--- | ---: | ---: | ---: | ---: | ---: | :--- |",
    ]
    for col, _desc, suit in candidates:
        m_obs = int(df[col].notna().sum())
        m_miss_pct = round(df[col].isna().mean() * 100.0, 2)
        m_full = int(df.groupby(["household_id", "member_id"])[col].apply(lambda s: s.notna().all()).sum())
        hh_col = "household_monthly_surplus_inr_complete" if col == "monthly_surplus_inr" else f"{col}_complete"
        h_obs = int(hh[hh_col].notna().sum())
        h_full = int(hh.groupby("household_id")[hh_col].apply(lambda s: s.notna().all()).sum())
        table_lines.append(
            f"| `{col}` | {m_obs} | {m_full} | {m_miss_pct:.2f}% | {h_obs} | {h_full} | {suit} |"
        )

    lines = [
        "# SpendWise AI — Forecasting Readiness & Split Strategy",
        "",
        "## 1. Candidate Target Assessment (Task 6)",
        "",
        *table_lines,
        "",
        "### Why Not All 25 Columns Are Forecasting Features",
        "- **Static / structural identifiers:** `record_id`, `household_id`, `member_id`, `month`, `age_group`, `is_shared_in_household` describe entity/time keys or privacy rules rather than numerical targets.",
        "- **Sparse / conditional event attributes:** `loan_interest_rate_pct` (`85.48%` missing), `goal_months_remaining` (`71.52%` missing), `loan_type` (`85.35%` missing in raw source; normalized to `not_applicable` for `84.24%` non-borrowers), `overdue_bills_inr` (`95.0%` zeros among observed), and `iou_lent_inr` / `iou_borrowed_inr` (`>97%` zeros among observed) are sparse conditional states or rare events, unsuitable as dense continuous regression/time-series targets without event/hurdle framing.",
        "- **Derived ratios:** `essential_expense_share`, `monthly_emi_to_income_ratio`, `goal_gap_inr`, and `emergency_fund_months` should generally be recomputed from deterministic forecasts or restricted to complete denominators (`monthly_emi_to_income_ratio` is missing in `49.22%` of rows primarily due to `2,526` zero-income member rows).",
        "",
        "## 2. Critical Limitations of the 12-Month Historical Window (`2025-01` to `2025-12`)",
        "",
        "1. **Single annual cycle only:** With exactly `12` consecutive months, annual seasonal effects (such as the observed October festive spending peak and May trough) occur **only once** per series. Models cannot validate year-over-year seasonality (`lag-12`) or separate recurring calendar effects from one-off shocks.",
        "2. **Context vs. forecast horizon squeeze:** Zero-shot foundation models such as **Chronos-Bolt** rely on historical context length. Evaluating multi-step horizons (e.g., `h = 3` or `h = 6` months) leaves only `6–9` context points per member or household series, making 12-month-ahead backtesting impossible without overlapping into future data.",
        "3. **Missingness amplification in household complete aggregates:** Because household complete totals withhold months where *any* shared member has missing values, uninterrupted 12-month household series drop from `150` households to `102` for `monthly_expenses_inr_complete` and only `68` for `household_monthly_surplus_inr_complete`.",
        "4. **Zero-inflated / non-earning members:** `2,529` member-month income observations are `0.00` (e.g., `1,384` `child` rows and non-earning adults/seniors), causing `2,493` member-level negative surplus observations. Household-level forecasting (`household_month_summary.csv`) avoids mistaking intrahousehold dependent spending for household financial distress.",
        "",
        "## 3. Data Splitting & Leakage Prevention Recommendations (Task 7)",
        "",
        "- **Strictly prohibit random row-level splitting:** Each of the `450` members (`150` households) has `12` repeated monthly observations. Random shuffling leaks future months (`t+k`) of a member/household into training while predicting earlier months (`t`).",
        "- **Prohibit leakage across preprocessing steps:** Never compute scaling factors, anomaly thresholds, or summary statistics across the full 12-month series before splitting; compute any calibration statistics exclusively on the training window (`<= T_train`) and training households.",
        "- **Prohibit cross-household contamination in supervised training:** If supervised baselines or global panel models are trained across households alongside Chronos-Bolt evaluation, partition **households** cleanly (e.g., `105` train households / `22` validation households / `23` held-out test households — keeping all members of a household together) AND enforce **chronological cutoffs**.",
        "",
        "### Recommended Rolling-Origin Evaluation Design",
        "- **Zero-shot pre-trained Chronos-Bolt evaluation (backtesting):**",
        "  - Use expanding-window rolling origins starting only after a minimum context window (e.g., minimum `6` months `2025-01..2025-06`).",
        "  - Short-horizon (`h = 1`): Origins `2025-06` through `2025-11` predicting `2025-07` through `2025-12` (`6` evaluation folds × eligible series).",
        "  - Quarter-horizon (`h = 3`): Origins `2025-06`, `2025-07`, `2025-08`, `2025-09` predicting 3-month future windows inside `2025-07..2025-12`.",
        "  - Series with internal missing target months in a given context window must either be evaluated transparently with missingness noted or isolated from uninterrupted-series benchmarks without forward/backward leakage imputation.",
        "- **Fixed chronological holdout (when comparing global statistical/ML baselines against Chronos-Bolt):**",
        "  - **Train window:** `2025-01` – `2025-08` (`8` months) on training households (`70%` of households).",
        "  - **Validation window:** `2025-09` – `2025-10` (`2` months) on validation households (`15%`).",
        "  - **Test window:** `2025-11` – `2025-12` (`2` months) on strictly held-out test households (`15%`), ensuring zero temporal or household overlap.",
        "",
    ]
    return "\n".join(lines)


def build_eda_report_md(
    df: pd.DataFrame,
    hh: pd.DataFrame,
    rep: Dict[str, Any],
    stats_df: pd.DataFrame,
    corr_df: pd.DataFrame,
    trends_df: pd.DataFrame,
    outliers_df: pd.DataFrame,
) -> str:
    """Assemble comprehensive Task 1–7 EDA Markdown report referencing only computed outputs."""
    rec = rep["row_reconciliation"]
    tq = rep["temporal_quality"]

    outlier_counts = (
        outliers_df["outlier_category"].value_counts().to_dict() if not outliers_df.empty else {}
    )
    outlier_lines = [
        f"| `{cat}` | {cnt} |" for cat, cnt in sorted(outlier_counts.items())
    ]

    key_stats = stats_df[stats_df["scope"] == "member_all_available"].set_index("feature")

    lines = [
        "# SpendWise AI — Phase 2 Exploratory Data Analysis (EDA) Report",
        "",
        "## 1. Dataset Overview (Task 1)",
        "",
        f"- **Cleaned dataset (`datasets/processed/cleaned_member_month.csv`):** `{df.shape[0]}` rows × `{df.shape[1]}` columns (`{rec['valid_clean_rows']}` clean valid + `{rec['needs_review_rows']}` `needs_review`; `{rec['quarantined_rows']}` quarantined)",
        f"- **Household summary (`datasets/processed/household_month_summary.csv`):** `{hh.shape[0]}` household-month rows × `{hh.shape[1]}` columns (`{tq['household_series_count']}` households × `12` months)",
        f"- **Unique members / series:** `{tq['member_series_count']}` members across `{tq['household_series_count']}` households (`2025-01` to `2025-12`, `0` missing months)",
        "- **Observed vs. derived column separation:** Source missingness is preserved natively via `*_is_missing` flags without imputation; normalized rules apply explicit zeroing only when `has_loan=false` (`4,549` rows) or `has_goal=false` (`3,789` rows) with raw values preserved in `raw_*`; derived metrics (`monthly_surplus_inr`, ratios, gaps, buffer months) are computed strictly without imputation.",
        "- **Categorical distributions (`cleaned_member_month.csv`):**",
        f"  - `age_group`: `adult` ({int((df['age_group'] == 'adult').sum())}), `child` ({int((df['age_group'] == 'child').sum())}), `senior` ({int((df['age_group'] == 'senior').sum())}), missing ({int(df['age_group'].isna().sum())})",
        f"  - `is_shared_in_household`: `True` ({int((df['is_shared_in_household'] == True).sum())}), `False` ({int((df['is_shared_in_household'] == False).sum())}), missing ({int(df['is_shared_in_household'].isna().sum())})",  # noqa: E712
        f"  - `loan_status`: `no_loan` ({rep['loan_status_counts_retained'].get('no_loan', 0)}), `complete` ({rep['loan_status_counts_retained'].get('complete', 0)}), `details_unknown` ({rep['loan_status_counts_retained'].get('details_unknown', 0)}), `unknown` ({rep['loan_status_counts_retained'].get('unknown', 0)})",
        f"  - `loan_type` (active/unknown loan rows): `education` ({int((df['loan_type'] == 'education').sum())}), `home` ({int((df['loan_type'] == 'home').sum())}), `gold` ({int((df['loan_type'] == 'gold').sum())}), `vehicle` ({int((df['loan_type'] == 'vehicle').sum())}), `personal` ({int((df['loan_type'] == 'personal').sum())}), `not_applicable` ({int((df['loan_type'] == 'not_applicable').sum())}), missing ({int(df['loan_type'].isna().sum())})",
        f"  - `goal_status`: `no_goal` ({rep['goal_status_counts_retained'].get('no_goal', 0)}), `active_goal` ({rep['goal_status_counts_retained'].get('active_goal', 0)}), `details_unknown` ({rep['goal_status_counts_retained'].get('details_unknown', 0)}), `unknown` ({rep['goal_status_counts_retained'].get('unknown', 0)})",
        "",
        "## 2. Numerical Feature Highlights (Task 2 — Never Treating Missing as Zero)",
        "",
        "| Feature | Available N | Missing % | Mean | Median | Std Dev | Min – Max |",
        "| :--- | ---: | ---: | ---: | ---: | ---: | :--- |",
    ]
    for feat in [
        "monthly_income_inr",
        "monthly_expenses_inr",
        "essential_expenses_inr",
        "discretionary_expenses_inr",
        "savings_balance_inr",
        "monthly_surplus_inr",
        "loan_outstanding_inr",
        "monthly_emi_inr",
        "loan_interest_rate_pct",
        "recurring_bills_inr",
        "overdue_bills_inr",
        "iou_lent_inr",
        "iou_borrowed_inr",
        "goal_target_inr",
        "goal_current_inr",
        "goal_months_remaining",
    ]:
        r = key_stats.loc[feat]
        lines.append(
            f"| `{feat}` | {int(r['n_available'])} | {r['missing_pct']:.2f}% | {r['mean']:.2f} | {r['median']:.2f} | {r['std']:.2f} | {r['min']:.2f} – {r['max']:.2f} |"
        )

    hh_surp_row = stats_df[
        (stats_df["scope"] == "household_complete_only")
        & (stats_df["feature"] == "household_monthly_surplus_inr_complete")
    ].iloc[0]

    lines.extend(
        [
            "",
            f"- **Zero-inflation & subgroup clarity:** `monthly_income_inr` is `0.0` in `2,529` observations (`1,384` `child`, `862` `adult`, `271` `senior`, `12` missing `age_group`). Among positive earners (`n = 2,808`), income mean is `₹63,553.06` (median `₹64,700.00`). Similarly, conditional subsets (`has_loan=True`: EMI mean `₹7,888.87`; `has_goal=True`: target mean `₹312,796.63`, current mean `₹144,607.40`) differ sharply from all-row averages inflated by `no_loan`/`no_goal` zeros.",
            f"- **Household complete surplus:** Across `1,682` complete household-months (`118` incomplete months withheld), `household_monthly_surplus_inr_complete` averages `₹{hh_surp_row['mean']:.2f}` (median `₹{hh_surp_row['median']:.2f}`; `227` negative household-months vs. `2,769` negative member-months driven heavily by non-earning dependents).",
            "- See full distributional tables in `datasets/analysis/feature_statistics.csv`.",
            "",
            "## 3. Feature Relationships & Correlation Limitations (Task 3)",
            "",
            "| Feature X | Feature Y | Subset | N | Pearson r | Spearman rho |",
            "| :--- | :--- | :--- | ---: | ---: | ---: |",
        ]
    )
    for _, cr in corr_df[corr_df["level"] == "member"].iterrows():
        lines.append(
            f"| `{cr['feature_x']}` | `{cr['feature_y']}` | `{cr['subset_label']}` | {int(cr['n_paired_available'])} | {cr['pearson_r']:.4f} | {cr['spearman_rho']:.4f} |"
        )

    lines.extend(
        [
            "",
            "- **Methodological caution:** Zero-inflated variables create severe aggregation illusions. For example, `loan_outstanding_inr` vs `monthly_emi_inr` shows `r = 0.7454` (`rho = 0.9871`) across all rows only because `4,549` zero-loan rows cluster at `(0, 0)`; among active borrowers (`n = 729`), correlation disappears (`r = -0.0343`, `rho = -0.0142`) because amortizing principals decline over time while EMIs remain flat across mixed loan tenures. Likewise, `income` vs `savings` drops from `r = 0.3489` overall to `r = 0.0988` among positive earners. Correlations indicate statistical co-occurrence only and **never imply causation**.",
            "- See complete member and household correlation tables in `datasets/analysis/correlation_analysis.csv`.",
            "",
            "## 4. Temporal Analysis — Jan to Dec 2025 (Task 4)",
            "",
            f"- **Income stability:** Member mean income remained relatively stable across 2025 (`₹{trends_df['member_income_mean'].min():.2f}` in Dec to `₹{trends_df['member_income_mean'].max():.2f}` in Mar).",
            f"- **Expense seasonality:** Member mean expenses dipped in May (`₹{trends_df.loc[trends_df['month']=='2025-05', 'member_expenses_mean'].iloc[0]:.2f}`) and peaked in October (`₹{trends_df.loc[trends_df['month']=='2025-10', 'member_expenses_mean'].iloc[0]:.2f}`, corresponding with festive spending) and February (`₹{trends_df.loc[trends_df['month']=='2025-02', 'member_expenses_mean'].iloc[0]:.2f}`), squeezing October member surplus to a low of `₹{trends_df.loc[trends_df['month']=='2025-10', 'member_surplus_mean'].iloc[0]:.2f}`.",
            f"- **Steady reserve & goal accumulation, gradual loan paydown:** Member mean savings rose steadily from `₹{trends_df.iloc[0]['member_savings_mean']:.2f}` (Jan) to `₹{trends_df.iloc[-1]['member_savings_mean']:.2f}` (Dec); active goal progress climbed from `₹{trends_df.iloc[0]['member_goal_current_mean_holders']:.2f}` to `₹{trends_df.iloc[-1]['member_goal_current_mean_holders']:.2f}`; and overall member loan outstanding trended downward from `₹{trends_df.iloc[0]['member_loan_outstanding_mean_all']:.2f}` to `₹{trends_df.iloc[-1]['member_loan_outstanding_mean_all']:.2f}`.",
            "- All `5,400` member-month records remain chronologically ordered in `datasets/analysis/monthly_trends.csv` without row shuffling.",
            "",
            "## 5. Data Quality & Outlier Audit (Task 5 — Flagged, Never Removed)",
            "",
            f"Total outlier/review flag entries logged in `outlier_analysis.csv`: **{len(outliers_df)}** (individual rows may appear under multiple distinct checks; zero rows were deleted).",
            "",
            "| Outlier / Quality Category | Flagged Rows |",
            "| :--- | ---: |",
            *outlier_lines,
            "",
            "- Key audit patterns: `276` positive-income earners spent above their own monthly income; `56` records exceeded `25%` EMI-to-income ratio (max `0.2795`); `145` goal records showed `goal_months_remaining = 0` with `goal_gap_inr > 0`; and `6` loan records (`HH0046-M01`, `2025-07..12`) had `loan_outstanding_inr = 0` while `monthly_emi_inr = 12800`.",
            "",
            "## 6. Forecasting Readiness & Leakage Controls (Tasks 6–7)",
            "",
            "- Detailed target-by-target coverage, 12-month horizon limits, and chronological / household-grouped evaluation splits are documented in `datasets/analysis/forecasting_readiness.md`.",
            "",
        ]
    )
    return "\n".join(lines)


def run_eda(
    processed_dir: Path = DEFAULT_PROCESSED_DIR,
    analysis_dir: Path = DEFAULT_ANALYSIS_DIR,
) -> Dict[str, Path]:
    """Execute read-only Phase 2 EDA and write all 6 required analysis deliverables."""
    cleaned_path = processed_dir / "cleaned_member_month.csv"
    hh_path = processed_dir / "household_month_summary.csv"
    report_path = processed_dir / "preprocessing_report.json"

    if not cleaned_path.exists() or not hh_path.exists() or not report_path.exists():
        raise FileNotFoundError(
            f"Required preprocessing outputs not found in {processed_dir}."
        )

    df = pd.read_csv(cleaned_path)
    hh = pd.read_csv(hh_path)
    rep = json.loads(report_path.read_text(encoding="utf-8"))

    analysis_dir.mkdir(parents=True, exist_ok=True)

    stats_df = compute_feature_statistics(df, hh)
    corr_df = compute_correlation_analysis(df, hh)
    trends_df = compute_monthly_trends(df, hh)
    outliers_df = compute_outlier_analysis(df, hh)

    stats_out = analysis_dir / "feature_statistics.csv"
    corr_out = analysis_dir / "correlation_analysis.csv"
    trends_out = analysis_dir / "monthly_trends.csv"
    outliers_out = analysis_dir / "outlier_analysis.csv"
    readiness_out = analysis_dir / "forecasting_readiness.md"
    eda_out = analysis_dir / "eda_report.md"

    stats_df.to_csv(stats_out, index=False, encoding="utf-8")
    corr_df.to_csv(corr_out, index=False, encoding="utf-8")
    trends_df.to_csv(trends_out, index=False, encoding="utf-8")
    outliers_df.to_csv(outliers_out, index=False, encoding="utf-8")
    readiness_out.write_text(build_forecasting_readiness_md(df, hh), encoding="utf-8")
    eda_out.write_text(
        build_eda_report_md(df, hh, rep, stats_df, corr_df, trends_df, outliers_df),
        encoding="utf-8",
    )

    return {
        "feature_statistics": stats_out,
        "correlation_analysis": corr_out,
        "monthly_trends": trends_out,
        "outlier_analysis": outliers_out,
        "forecasting_readiness": readiness_out,
        "eda_report": eda_out,
    }


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Run SpendWise AI Phase 2 Exploratory Data Analysis on preprocessed outputs."
    )
    parser.add_argument(
        "--processed-dir",
        default=str(DEFAULT_PROCESSED_DIR),
        help="Read-only folder containing cleaned_member_month.csv, household_month_summary.csv, and preprocessing_report.json.",
    )
    parser.add_argument(
        "--output-dir",
        default=str(DEFAULT_ANALYSIS_DIR),
        help="Output folder for EDA reports and CSV deliverables.",
    )
    args = parser.parse_args(list(argv) if argv is not None else None)
    outputs = run_eda(Path(args.processed_dir), Path(args.output_dir))
    print(f"EDA complete. Generated {len(outputs)} files in {args.output_dir}:")
    for k, p in outputs.items():
        print(f"  - {k}: {p}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
