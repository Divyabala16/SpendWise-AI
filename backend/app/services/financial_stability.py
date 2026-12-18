"""Deterministic, transparent Financial Stability Assessment engine for SpendWise AI.

Rules enforced:
- Evaluates 7 documented indicators with explicit formulas and weights.
- Never invents missing financial figures or converts missing inputs to zero.
- Never divides by zero.
- Re-scales overall score strictly across *available* indicator weights when
  at least core cash-flow indicators are present; returns status='insufficient_data'
  if core inputs are missing.
- Never guarantees future financial wellbeing.
"""

from __future__ import annotations

from typing import List, Optional

from app.models.schemas import FinancialStabilityAssessment, FinancialStabilityIndicator


def _round2(val: float) -> float:
    return round(float(val), 2)


def compute_financial_stability(
    *,
    monthly_income: Optional[float],
    monthly_expenses: Optional[float],
    essential_expenses: Optional[float],
    monthly_emi: Optional[float],
    monthly_bills_commitments: Optional[float],
    monthly_surplus: Optional[float],
    savings_balance: Optional[float],
    overdue_bills_amount: Optional[float],
    overdue_bills_count: int = 0,
    goal_target_total: Optional[float] = None,
    goal_current_total: Optional[float] = None,
    active_goals_count: int = 0,
) -> FinancialStabilityAssessment:
    """Calculate transparent, rule-based household financial stability."""
    indicators: List[FinancialStabilityIndicator] = []
    positive: List[str] = []
    risks: List[str] = []
    observations: List[str] = []

    # 1. Savings Rate (weight 20)
    if monthly_income is not None and monthly_income > 0 and monthly_surplus is not None:
        sr_pct = round((monthly_surplus / monthly_income) * 100.0, 1)
        if sr_pct >= 20.0:
            sr_status, sr_pts = "healthy", 20.0
            positive.append(f"Savings rate is {sr_pct}% (meets or exceeds the 20% benchmark).")
        elif sr_pct >= 5.0:
            sr_status, sr_pts = "caution", 12.0
            observations.append(f"Savings rate is {sr_pct}% (between 5% and 20%).")
        elif sr_pct >= 0.0:
            sr_status, sr_pts = "needs_attention", 5.0
            risks.append(f"Thin savings rate of {sr_pct}% leaves minimal buffer for shocks.")
        else:
            sr_status, sr_pts = "needs_attention", 0.0
            risks.append(f"Negative savings rate ({sr_pct}%) indicates outflows exceed income.")
        indicators.append(
            FinancialStabilityIndicator(
                key="savings_rate",
                label="Net Savings Rate",
                numeric_value=sr_pct,
                value_display=f"{sr_pct}%",
                weight=20.0,
                weighted_points=sr_pts,
                max_points=20.0,
                status=sr_status,
                formula=f"({monthly_surplus:,.2f} / {monthly_income:,.2f}) * 100 = {sr_pct}%",
                caveat="Computed strictly on known shared monthly income and surplus.",
            )
        )
    else:
        indicators.append(
            FinancialStabilityIndicator(
                key="savings_rate",
                label="Net Savings Rate",
                numeric_value=None,
                value_display="Unavailable (missing or zero income / surplus)",
                weight=20.0,
                weighted_points=None,
                max_points=20.0,
                status="insufficient_data",
                formula="(Monthly Surplus / Confirmed Monthly Income) * 100",
                caveat="Requires positive known monthly income and monthly expenses.",
            )
        )

    # 2. Monthly Surplus (weight 15)
    if monthly_surplus is not None:
        if monthly_surplus > 0:
            ms_status, ms_pts = "healthy", 15.0
            positive.append(f"Positive monthly surplus of INR {monthly_surplus:,.0f}.")
        elif monthly_surplus == 0:
            ms_status, ms_pts = "caution", 8.0
            observations.append("Monthly surplus is exactly breakeven (INR 0).")
        else:
            ms_status, ms_pts = "needs_attention", 2.0
            risks.append(f"Monthly deficit of INR {abs(monthly_surplus):,.0f}.")
        indicators.append(
            FinancialStabilityIndicator(
                key="monthly_surplus",
                label="Monthly Surplus After Commitments",
                numeric_value=_round2(monthly_surplus),
                value_display=f"INR {monthly_surplus:,.0f}",
                weight=15.0,
                weighted_points=ms_pts,
                max_points=15.0,
                status=ms_status,
                formula="Confirmed Income - Recorded Expenses - Active Commitments (when separate)",
                caveat="Negative values reduce score without fabricating inflows.",
            )
        )
    else:
        indicators.append(
            FinancialStabilityIndicator(
                key="monthly_surplus",
                label="Monthly Surplus After Commitments",
                numeric_value=None,
                value_display="Unavailable",
                weight=15.0,
                weighted_points=None,
                max_points=15.0,
                status="insufficient_data",
                formula="Monthly Income - Monthly Outflows",
                caveat="Requires both income and expense figures.",
            )
        )

    # 3. EMI-to-Income Ratio (weight 15)
    if monthly_income is not None and monthly_income > 0 and monthly_emi is not None:
        emi_pct = round((monthly_emi / monthly_income) * 100.0, 1)
        if emi_pct <= 20.0:
            emi_status, emi_pts = "healthy", 15.0
            positive.append(f"Manageable EMI burden at {emi_pct}% of monthly income.")
        elif emi_pct <= 35.0:
            emi_status, emi_pts = "caution", 9.0
            observations.append(f"Moderate EMI-to-income ratio of {emi_pct}%.")
        else:
            emi_status, emi_pts = "needs_attention", 3.0
            risks.append(f"High debt servicing burden: EMIs consume {emi_pct}% of income.")
        indicators.append(
            FinancialStabilityIndicator(
                key="emi_to_income_ratio",
                label="EMI-to-Income Ratio",
                numeric_value=emi_pct,
                value_display=f"{emi_pct}%",
                weight=15.0,
                weighted_points=emi_pts,
                max_points=15.0,
                status=emi_status,
                formula=f"({monthly_emi:,.2f} / {monthly_income:,.2f}) * 100 = {emi_pct}%",
                caveat="Reflects only explicitly known active EMIs and confirmed income.",
            )
        )
    else:
        indicators.append(
            FinancialStabilityIndicator(
                key="emi_to_income_ratio",
                label="EMI-to-Income Ratio",
                numeric_value=None,
                value_display="Unavailable (missing EMI or positive income)",
                weight=15.0,
                weighted_points=None,
                max_points=15.0,
                status="insufficient_data",
                formula="(Monthly EMI / Confirmed Monthly Income) * 100",
                caveat="Cannot divide by zero or evaluate unknown EMI figures.",
            )
        )

    # 4. Essential Expense Share (weight 10)
    if essential_expenses is not None and monthly_expenses is not None and monthly_expenses > 0:
        ess_pct = round((essential_expenses / monthly_expenses) * 100.0, 1)
        if ess_pct <= 70.0:
            ess_status, ess_pts = "healthy", 10.0
            positive.append(f"Essential expense share is {ess_pct}% of total spending, leaving discretionary flexibility.")
        elif ess_pct <= 85.0:
            ess_status, ess_pts = "caution", 6.0
            observations.append(f"Essential spending represents {ess_pct}% of monthly expenses.")
        else:
            ess_status, ess_pts = "needs_attention", 2.0
            risks.append(f"High fixed/essential share ({ess_pct}% of expenses) reduces monthly flexibility.")
        indicators.append(
            FinancialStabilityIndicator(
                key="essential_expense_share",
                label="Essential Expense Share",
                numeric_value=ess_pct,
                value_display=f"{ess_pct}%",
                weight=10.0,
                weighted_points=ess_pts,
                max_points=10.0,
                status=ess_status,
                formula=f"({essential_expenses:,.2f} / {monthly_expenses:,.2f}) * 100 = {ess_pct}%",
                caveat="Measures essential vs. total recorded expenses.",
            )
        )
    else:
        indicators.append(
            FinancialStabilityIndicator(
                key="essential_expense_share",
                label="Essential Expense Share",
                numeric_value=None,
                value_display="Unavailable (breakdown not provided)",
                weight=10.0,
                weighted_points=None,
                max_points=10.0,
                status="insufficient_data",
                formula="(Essential Expenses / Total Monthly Expenses) * 100",
                caveat="Requires both essential and total expenses > 0.",
            )
        )

    # 5. Emergency Fund Coverage (weight 20)
    outflow_denom = (
        essential_expenses
        if (essential_expenses is not None and essential_expenses > 0)
        else (
            (monthly_expenses or 0.0) + (monthly_emi or 0.0) + (monthly_bills_commitments or 0.0)
            if monthly_expenses is not None
            else None
        )
    )
    if savings_balance is not None and outflow_denom is not None and outflow_denom > 0:
        cov_months = round(savings_balance / outflow_denom, 1)
        if cov_months >= 6.0:
            ef_status, ef_pts = "healthy", 20.0
            positive.append(f"Emergency reserve covers {cov_months} months of monthly outflows.")
        elif cov_months >= 3.0:
            ef_status, ef_pts = "caution", 12.0
            observations.append(f"Emergency coverage is {cov_months} months (target benchmark is 6+ months).")
        else:
            ef_status, ef_pts = "needs_attention", 4.0
            risks.append(f"Low emergency buffer ({cov_months} months of coverage).")
        indicators.append(
            FinancialStabilityIndicator(
                key="emergency_fund_coverage",
                label="Emergency Fund Coverage",
                numeric_value=cov_months,
                value_display=f"{cov_months} months",
                weight=20.0,
                weighted_points=ef_pts,
                max_points=20.0,
                status=ef_status,
                formula=f"{savings_balance:,.2f} / {outflow_denom:,.2f} = {cov_months} months",
                caveat="Assumes reported savings or emergency goal balances remain accessible.",
            )
        )
    else:
        indicators.append(
            FinancialStabilityIndicator(
                key="emergency_fund_coverage",
                label="Emergency Fund Coverage",
                numeric_value=None,
                value_display="Unavailable (missing savings or outflow denominator)",
                weight=20.0,
                weighted_points=None,
                max_points=20.0,
                status="insufficient_data",
                formula="Available Savings Balance / Monthly Essential Outflow",
                caveat="Requires recorded savings/emergency reserve and positive monthly outflow.",
            )
        )

    # 6. Overdue Commitments (weight 10)
    if overdue_bills_amount is not None:
        if overdue_bills_amount == 0 and overdue_bills_count == 0:
            od_status, od_pts = "healthy", 10.0
            positive.append("Zero overdue bills recorded.")
        else:
            od_status, od_pts = "needs_attention", 2.0
            risks.append(
                f"Overdue bills present (INR {overdue_bills_amount:,.0f}"
                + (f", {overdue_bills_count} bill(s)" if overdue_bills_count > 0 else "")
                + ")."
            )
        indicators.append(
            FinancialStabilityIndicator(
                key="overdue_commitments",
                label="Overdue Commitments",
                numeric_value=_round2(overdue_bills_amount),
                value_display=f"INR {overdue_bills_amount:,.0f}",
                weight=10.0,
                weighted_points=od_pts,
                max_points=10.0,
                status=od_status,
                formula="Recorded Overdue Bills Amount (INR 0 = healthy)",
                caveat="Tracks only explicitly reported overdue obligations.",
            )
        )
    else:
        indicators.append(
            FinancialStabilityIndicator(
                key="overdue_commitments",
                label="Overdue Commitments",
                numeric_value=None,
                value_display="Unavailable (overdue field missing)",
                weight=10.0,
                weighted_points=None,
                max_points=10.0,
                status="insufficient_data",
                formula="Overdue Bills Amount",
                caveat="Missing overdue values are not assumed zero.",
            )
        )

    # 7. Savings Goal Progress (weight 10)
    if goal_target_total is not None and goal_target_total > 0 and goal_current_total is not None:
        gp_pct = round(min(100.0, (goal_current_total / goal_target_total) * 100.0), 1)
        if gp_pct >= 50.0:
            gp_status, gp_pts = "healthy", 10.0
            positive.append(f"Savings goal progress is {gp_pct}% toward target.")
        elif gp_pct >= 20.0:
            gp_status, gp_pts = "caution", 7.0
            observations.append(f"Savings goals are {gp_pct}% funded ({active_goals_count} active record/goal).")
        else:
            gp_status, gp_pts = "needs_attention", 3.0
            observations.append(f"Early-stage goal progress at {gp_pct}% toward target.")
        indicators.append(
            FinancialStabilityIndicator(
                key="savings_goal_progress",
                label="Savings Goal Progress",
                numeric_value=gp_pct,
                value_display=f"{gp_pct}%",
                weight=10.0,
                weighted_points=gp_pts,
                max_points=10.0,
                status=gp_status,
                formula=f"min(100, ({goal_current_total:,.2f} / {goal_target_total:,.2f}) * 100) = {gp_pct}%",
                caveat="Applies when active savings goals with target > 0 are present.",
            )
        )
    else:
        indicators.append(
            FinancialStabilityIndicator(
                key="savings_goal_progress",
                label="Savings Goal Progress",
                numeric_value=None,
                value_display="Unavailable (no active goal target > 0)",
                weight=10.0,
                weighted_points=None,
                max_points=10.0,
                status="insufficient_data",
                formula="(Goal Current / Goal Target) * 100",
                caveat="Add a savings goal or map goal columns to evaluate progress.",
            )
        )

    available_inds = [ind for ind in indicators if ind.weighted_points is not None]
    available_weight = sum(ind.weight for ind in available_inds)
    coverage_pct = round(available_weight, 1)

    has_core_cashflow = any(i.key == "monthly_surplus" and i.weighted_points is not None for i in indicators)
    if available_weight < 30.0 or not has_core_cashflow:
        overall_score: Optional[float] = None
        overall_status = "insufficient_data"
        observations.append(
            "Insufficient verified cash-flow metrics to compute a composite stability score without fabricating missing values."
        )
    else:
        earned = sum(ind.weighted_points or 0.0 for ind in available_inds)
        overall_score = round((earned / available_weight) * 100.0, 1)
        if overall_score >= 75.0:
            overall_status = "strong"
        elif overall_score >= 50.0:
            overall_status = "moderate"
        else:
            overall_status = "needs_attention"

    return FinancialStabilityAssessment(
        overall_score=overall_score,
        max_possible_score=100.0,
        available_weight_coverage_pct=coverage_pct,
        status=overall_status,
        scoring_rule=(
            "Composite Score = (Sum of Earned Points Across Available Indicators / Sum of Available Weights) * 100; "
            "requires monthly surplus and >=30% total weight coverage. Missing metrics remain excluded rather than zeroed."
        ),
        indicators=indicators,
        positive_indicators=positive,
        risks=risks,
        observations=observations,
    )
