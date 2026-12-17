"""Deterministic financial calculation modules for SpendWise AI.

All arithmetic is executed strictly in Python with explicit formulas and caveats.
No language model is ever asked to perform financial arithmetic.
"""

from __future__ import annotations

import math
from datetime import date
from typing import Any, Dict, Iterable, List, Optional, Tuple

from app.models.schemas import (
    AffordabilityRequest,
    AffordabilityResponse,
    EmiRequest,
    EmiResponse,
    GoalPlanMetrics,
    ProjectionPoint,
    ProjectionRequest,
    ProjectionResponse,
    ResilienceIndicator,
)


def _round_inr(value: float) -> float:
    return round(float(value), 2)


def _months_between(start: date, end: date) -> int:
    """Whole months between two dates (rounded up for partial current month if end >= start)."""
    if end <= start:
        return 0
    year_diff = end.year - start.year
    month_diff = end.month - start.month
    total_months = year_diff * 12 + month_diff
    if end.day > start.day:
        total_months += 1
    return max(1, total_months)


def calculate_household_cashflow(
    transactions: Iterable[Dict[str, Any]],
    bills: Iterable[Dict[str, Any]],
    loans: Iterable[Dict[str, Any]],
    members_by_id: Dict[str, Dict[str, Any]],
    target_month: Optional[str] = None,
) -> Dict[str, Any]:
    """Calculate household monthly cash flow while respecting member privacy consent.

    Formula:
    - Shared Confirmed Income = sum(income transactions where is_private=False and member.share_with_household=True)
    - Shared Recorded Expenses = sum(expense transactions where is_private=False and member.share_with_household=True)
    - Active Monthly Commitments = sum(active loan EMIs) + sum(unpaid monthly-equivalent upcoming/overdue bills)
    - Available Balance (After Expenses) = Shared Confirmed Income - Shared Recorded Expenses
    - Available Balance (After Commitments) = Shared Confirmed Income - Shared Recorded Expenses - Active Monthly Commitments
    """
    confirmed_income = 0.0
    recorded_expenses = 0.0
    private_excluded_count = 0
    category_totals: Dict[str, float] = {}

    for tx in transactions:
        tx_date_str = str(tx.get("transaction_date", ""))
        if target_month and not tx_date_str.startswith(target_month):
            continue

        member_id = tx.get("member_id")
        member_shares = True
        if member_id and member_id in members_by_id:
            member_shares = bool(members_by_id[member_id].get("share_with_household", True))

        if tx.get("is_private") or not member_shares:
            private_excluded_count += 1
            continue

        amount = float(tx.get("amount", 0.0))
        if tx.get("type") == "income":
            confirmed_income += amount
        elif tx.get("type") == "expense":
            recorded_expenses += amount
            cat = str(tx.get("category") or "Other")
            category_totals[cat] = category_totals.get(cat, 0.0) + amount

    monthly_loan_emis = sum(
        float(loan.get("emi_amount", 0.0))
        for loan in loans
        if loan.get("status", "active") == "active"
    )

    upcoming_bill_commitments = 0.0
    for bill in bills:
        if bill.get("status") == "paid":
            continue
        amt = float(bill.get("amount", 0.0))
        freq = bill.get("frequency", "monthly")
        if freq == "quarterly":
            upcoming_bill_commitments += amt / 3.0
        elif freq == "yearly":
            upcoming_bill_commitments += amt / 12.0
        else:
            upcoming_bill_commitments += amt

    double_count_warning: Optional[str] = None
    for tx in transactions:
        if tx.get("type") == "expense":
            cat_lower = str(tx.get("category") or "").lower()
            desc_lower = str(tx.get("description") or "").lower()
            if loans and ("emi" in cat_lower or "loan repayment" in desc_lower):
                double_count_warning = (
                    "Note: At least one recorded expense transaction mentions EMI/loan repayment; "
                    "verify it is not also duplicated in active Loans."
                )
                break

    total_commitments = monthly_loan_emis + upcoming_bill_commitments
    available_after_expenses = confirmed_income - recorded_expenses
    available_after_commitments = confirmed_income - recorded_expenses - total_commitments

    return {
        "confirmed_income": _round_inr(confirmed_income),
        "recorded_expenses": _round_inr(recorded_expenses),
        "monthly_loan_emis": _round_inr(monthly_loan_emis),
        "upcoming_bill_commitments": _round_inr(upcoming_bill_commitments),
        "total_commitments": _round_inr(total_commitments),
        "available_after_expenses": _round_inr(available_after_expenses),
        "available_after_commitments": _round_inr(available_after_commitments),
        "available_balance": _round_inr(available_after_commitments),
        "private_entries_excluded_count": private_excluded_count,
        "double_counting_note": double_count_warning
        or "Recorded expenses exclude listed loan EMIs and unpaid bills; commitments are subtracted once.",
        "category_totals": {k: _round_inr(v) for k, v in sorted(category_totals.items(), key=lambda item: -item[1])},
        "formula": "Available Balance = Confirmed Shared Income - Shared Recorded Expenses - (Active Loan EMIs + Monthly-Equivalent Unpaid Bills)",
    }


def calculate_goal_commitments_summary(
    goals: Iterable[Dict[str, Any]],
    cashflow: Dict[str, Any],
    as_of_date: Optional[date] = None,
) -> Dict[str, Any]:
    """Summarize active savings goal monthly requirements and remaining unallocated cash."""
    today = as_of_date or date.today()
    active_plans: List[Dict[str, Any]] = []
    total_current_savings = 0.0
    total_monthly_needed = 0.0

    for g in goals:
        if g.get("status", "active") == "completed":
            continue
        current_amt = float(g.get("current_amount", 0.0))
        target_amt = float(g.get("target_amount", 0.0))
        raw_date = str(g.get("target_date") or today.isoformat())[:10]
        plan = calculate_goal_plan(
            target_amount=target_amt,
            current_amount=current_amt,
            target_date=date.fromisoformat(raw_date),
            as_of_date=today,
        )
        total_current_savings += current_amt
        total_monthly_needed += plan.estimated_monthly_saving_needed
        active_plans.append(
            {
                "title": g.get("title", "Goal"),
                "category": g.get("category", "General"),
                "current_amount": _round_inr(current_amt),
                "target_amount": _round_inr(target_amt),
                "target_date": raw_date,
                "months_remaining": plan.months_remaining,
                "estimated_monthly_saving_needed": plan.estimated_monthly_saving_needed,
            }
        )

    avail_after_expenses = float(cashflow.get("available_after_expenses", 0.0))
    avail_after_commitments = float(cashflow.get("available_balance", 0.0))
    monthly_req_rounded = _round_inr(total_monthly_needed)
    remaining_after_goals = _round_inr(avail_after_commitments - monthly_req_rounded)

    return {
        "active_goals_count": len(active_plans),
        "total_existing_goal_savings": _round_inr(total_current_savings),
        "monthly_goal_requirements": monthly_req_rounded,
        "income_minus_recorded_expenses": _round_inr(avail_after_expenses),
        "income_minus_expenses_and_commitments": _round_inr(avail_after_commitments),
        "remaining_cash_after_goals": remaining_after_goals,
        "goal_plans": active_plans,
        "formula": "Remaining Cash After Goals = Available Balance After Commitments - Sum(Active Goal Monthly Saving Needed)",
    }


def calculate_goal_plan(
    target_amount: float,
    current_amount: float,
    target_date: date,
    as_of_date: Optional[date] = None,
) -> GoalPlanMetrics:
    """Calculate remaining amount, time left, and estimated monthly saving needed."""
    today = as_of_date or date.today()
    target = float(target_amount)
    current = float(current_amount)
    remaining = max(0.0, _round_inr(target - current))
    progress_pct = min(100.0, round((current / target) * 100.0, 2)) if target > 0 else 0.0
    months_left = _months_between(today, target_date)

    if remaining == 0.0:
        monthly_needed = 0.0
        status_label = "Completed"
    elif target_date < today:
        monthly_needed = remaining
        status_label = "Overdue target date"
    else:
        monthly_needed = _round_inr(remaining / max(1, months_left))
        status_label = "On track / active"

    return GoalPlanMetrics(
        amount_remaining=remaining,
        progress_percent=progress_pct,
        months_remaining=months_left,
        estimated_monthly_saving_needed=monthly_needed,
        status_label=status_label,
        formula="Monthly Saving Needed = max(0, Target Amount - Current Savings) / max(1, Months Remaining)",
    )


def apply_goal_contribution(
    current_amount: float,
    target_amount: float,
    contribution_amount: float,
    target_date: date,
    as_of_date: Optional[date] = None,
) -> Tuple[float, str, GoalPlanMetrics]:
    """Apply a user-entered positive contribution amount to a goal and recalculate progress."""
    if contribution_amount <= 0:
        raise ValueError("Contribution amount must be greater than zero.")

    updated_amount = _round_inr(float(current_amount) + float(contribution_amount))
    new_status = "completed" if updated_amount >= float(target_amount) else "active"
    plan = calculate_goal_plan(
        target_amount=target_amount,
        current_amount=updated_amount,
        target_date=target_date,
        as_of_date=as_of_date,
    )
    return updated_amount, new_status, plan


def calculate_emi_estimate(req: EmiRequest) -> EmiResponse:
    """Calculate reducing-balance loan EMI and optional save-first comparison.

    Formula:
    - Monthly rate r = (annual_interest_rate / 12) / 100
    - If r == 0: EMI = P / n
    - Else: EMI = P * r * (1 + r)^n / ((1 + r)^n - 1)
    """
    p = float(req.principal)
    n = int(req.tenure_months)
    annual_rate = float(req.annual_interest_rate)
    r = (annual_rate / 12.0) / 100.0

    if r == 0.0:
        emi = p / n
    else:
        factor = math.pow(1.0 + r, n)
        emi = p * r * factor / (factor - 1.0)

    emi_rounded = _round_inr(emi)
    total_repayment = _round_inr(emi_rounded * n)
    total_interest = _round_inr(max(0.0, total_repayment - p))
    interest_pct = round((total_interest / p) * 100.0, 2) if p > 0 else 0.0

    save_first = None
    if req.monthly_saving_capacity and req.monthly_saving_capacity > 0:
        months_to_save = math.ceil(p / float(req.monthly_saving_capacity))
        save_first = {
            "monthly_saving_capacity": _round_inr(req.monthly_saving_capacity),
            "months_to_save_full_amount": months_to_save,
            "total_paid_if_saved_first": _round_inr(p),
            "estimated_interest_avoided": total_interest,
            "note": "Saving first avoids loan interest, assuming item price remains constant and funds stay accessible.",
        }

    return EmiResponse(
        principal=_round_inr(p),
        annual_interest_rate=annual_rate,
        tenure_months=n,
        estimated_monthly_emi=emi_rounded,
        total_repayment=total_repayment,
        total_interest=total_interest,
        interest_as_percent_of_principal=interest_pct,
        save_first_comparison=save_first,
        assumptions=[
            f"Fixed annual interest rate of {annual_rate}% compounded monthly on reducing balance.",
            "Excludes lender processing fees, GST on charges, insurance add-ons, or prepayment penalties.",
            "Provided as an illustrative estimate only, not a loan offer.",
        ],
        formula="EMI = P * r * (1 + r)^n / ((1 + r)^n - 1), where r = (annual_rate / 12) / 100",
    )


def evaluate_purchase_affordability(
    req: AffordabilityRequest,
    cashflow: Dict[str, Any],
) -> AffordabilityResponse:
    """Compare a planned purchase against available household cash after commitments and buffer."""
    monthly_income = float(cashflow["confirmed_income"])
    monthly_outflow = float(cashflow["recorded_expenses"]) + float(cashflow["total_commitments"])
    monthly_surplus = _round_inr(monthly_income - monthly_outflow)
    net_monthly_for_purchase = max(0.0, _round_inr(monthly_surplus - float(req.planned_monthly_goal_contribution)))

    safety_buffer = _round_inr(monthly_outflow * float(req.safety_buffer_months))
    usable_cash = _round_inr(max(0.0, float(req.upfront_cash_available) - safety_buffer))
    can_afford_outright = usable_cash >= float(req.purchase_price)
    shortfall = _round_inr(max(0.0, float(req.purchase_price) - usable_cash))

    months_to_save_first: Optional[int] = None
    if shortfall == 0:
        months_to_save_first = 0
    elif net_monthly_for_purchase > 0:
        months_to_save_first = math.ceil(shortfall / net_monthly_for_purchase)

    emi_result = calculate_emi_estimate(
        EmiRequest(
            principal=req.purchase_price,
            annual_interest_rate=req.loan_annual_interest_rate,
            tenure_months=req.loan_tenure_months,
            monthly_saving_capacity=net_monthly_for_purchase if net_monthly_for_purchase > 0 else None,
        )
    )

    emi_fits_surplus = emi_result.estimated_monthly_emi <= net_monthly_for_purchase

    return AffordabilityResponse(
        item_name=req.item_name,
        purchase_price=_round_inr(req.purchase_price),
        monthly_confirmed_income=_round_inr(monthly_income),
        monthly_expenses_and_commitments=_round_inr(monthly_outflow),
        monthly_surplus_after_commitments=monthly_surplus,
        upfront_cash_available=_round_inr(req.upfront_cash_available),
        recommended_safety_buffer=safety_buffer,
        usable_cash_after_buffer=usable_cash,
        can_afford_outright=can_afford_outright,
        shortfall_if_outright=shortfall,
        months_to_save_first=months_to_save_first,
        emi_comparison={
            "estimated_monthly_emi": emi_result.estimated_monthly_emi,
            "total_repayment_with_emi": emi_result.total_repayment,
            "total_interest_cost": emi_result.total_interest,
            "emi_fits_within_net_monthly_surplus": emi_fits_surplus,
            "net_monthly_surplus_after_goal_allocation": net_monthly_for_purchase,
        },
        assumptions=[
            f"Retains {req.safety_buffer_months} month(s) of expenses & commitments (INR {safety_buffer:,.2f}) as an untouched safety buffer.",
            f"Reserves INR {req.planned_monthly_goal_contribution:,.2f}/month for existing savings goals before evaluating surplus.",
            f"EMI comparison assumes {req.loan_annual_interest_rate}% annual interest over {req.loan_tenure_months} months.",
            "Only shared household transactions, active loan EMIs, and unpaid bills are included in commitments.",
        ],
        formula_breakdown=(
            f"Usable Cash = max(0, Upfront Cash {req.upfront_cash_available:,.0f} - Safety Buffer {safety_buffer:,.0f}) = {usable_cash:,.0f}; "
            f"Outright Shortfall = max(0, Price {req.purchase_price:,.0f} - Usable Cash {usable_cash:,.0f}) = {shortfall:,.0f}"
        ),
    )


def calculate_projection_scenarios(req: ProjectionRequest) -> ProjectionResponse:
    """Compute 1-year and 10-year scenario estimates under explicit user assumptions.

    Never presented as a forecast or guarantee.
    """
    monthly_rate = (float(req.assumed_annual_return_pct) / 100.0) / 12.0
    inflation_rate = float(req.assumed_inflation_pct) / 100.0
    step_up_rate = float(req.annual_contribution_step_up_pct) / 100.0

    balance = float(req.initial_savings)
    total_contributed = float(req.initial_savings)
    current_monthly_contrib = float(req.monthly_contribution)

    series: List[ProjectionPoint] = []
    for year in range(1, 11):
        for _ in range(12):
            balance = balance * (1.0 + monthly_rate) + current_monthly_contrib
            total_contributed += current_monthly_contrib
        real_value = balance / math.pow(1.0 + inflation_rate, year)
        series.append(
            ProjectionPoint(
                year=year,
                total_contributed=_round_inr(total_contributed),
                estimated_nominal_value=_round_inr(balance),
                estimated_real_value=_round_inr(real_value),
            )
        )
        current_monthly_contrib = current_monthly_contrib * (1.0 + step_up_rate)

    return ProjectionResponse(
        one_year=series[0],
        ten_year=series[9],
        yearly_series=series,
        assumptions=[
            f"Initial savings: INR {req.initial_savings:,.2f}",
            f"Starting monthly contribution: INR {req.monthly_contribution:,.2f} (annual step-up: {req.annual_contribution_step_up_pct}%)",
            f"Assumed nominal annual return: {req.assumed_annual_return_pct}% (compounded monthly, illustrative only)",
            f"Assumed annual inflation: {req.assumed_inflation_pct}% (used to compute today's purchasing-power estimate)",
            "Excludes taxes, exit loads, and market volatility. Future returns are not guaranteed.",
        ],
        formula="Monthly balance_t = balance_{t-1} * (1 + r/12) + contribution_t; Real Value_year = Nominal / (1 + inflation)^year",
    )


def calculate_resilience_indicators(
    cashflow: Dict[str, Any],
    goals: Iterable[Dict[str, Any]],
) -> List[ResilienceIndicator]:
    """Compute transparent household financial resilience indicators with formulas and caveats."""
    income = float(cashflow["confirmed_income"])
    expenses = float(cashflow["recorded_expenses"])
    emis = float(cashflow["monthly_loan_emis"])
    bills = float(cashflow["upcoming_bill_commitments"])
    essential_monthly_outflow = expenses + emis + bills

    indicators: List[ResilienceIndicator] = []

    # 1. Listed Debt-to-Income Ratio
    if income <= 0:
        indicators.append(
            ResilienceIndicator(
                name="Listed Debt Payments to Income",
                value_display="Not available (no shared income recorded)",
                numeric_value=None,
                status="insufficient_data",
                formula="(Active Monthly Loan EMIs / Confirmed Shared Monthly Income) * 100",
                caveat="Add confirmed shared income transactions to calculate debt-to-income ratio.",
            )
        )
    else:
        dti = round((emis / income) * 100.0, 1)
        dti_status = "healthy" if dti <= 30.0 else ("caution" if dti <= 45.0 else "needs_attention")
        indicators.append(
            ResilienceIndicator(
                name="Listed Debt Payments to Income",
                value_display=f"{dti}%",
                numeric_value=dti,
                status=dti_status,
                formula=f"({emis:,.0f} / {income:,.0f}) * 100 = {dti}%",
                caveat="Reflects only listed active loan EMIs against shared household income; private member finances and unlisted obligations are excluded.",
            )
        )

    # 2. Monthly Net Surplus Rate
    if income <= 0:
        indicators.append(
            ResilienceIndicator(
                name="Net Monthly Savings & Buffer Rate",
                value_display="Not available",
                numeric_value=None,
                status="insufficient_data",
                formula="((Confirmed Income - Recorded Expenses - Commitments) / Confirmed Income) * 100",
                caveat="Requires recorded shared income to compute percentage surplus.",
            )
        )
    else:
        available = float(cashflow["available_balance"])
        savings_rate = round((available / income) * 100.0, 1)
        sr_status = "healthy" if savings_rate >= 20.0 else ("caution" if savings_rate >= 5.0 else "needs_attention")
        indicators.append(
            ResilienceIndicator(
                name="Net Monthly Savings & Buffer Rate",
                value_display=f"{savings_rate}%",
                numeric_value=savings_rate,
                status=sr_status,
                formula=f"({available:,.0f} / {income:,.0f}) * 100 = {savings_rate}%",
                caveat="Depends on how completely expenses, bills, and EMIs are logged for the current period.",
            )
        )

    # 3. Emergency Savings Coverage (Months)
    emergency_saved = sum(
        float(g.get("current_amount", 0.0))
        for g in goals
        if "emergency" in str(g.get("category", "")).lower() or "emergency" in str(g.get("title", "")).lower()
    )
    if essential_monthly_outflow <= 0:
        indicators.append(
            ResilienceIndicator(
                name="Emergency Fund Coverage",
                value_display="Not available (no monthly outflows recorded)",
                numeric_value=None,
                status="insufficient_data",
                formula="Emergency Goal Savings / (Monthly Expenses + EMIs + Bills)",
                caveat="Record monthly expenses and commitments to measure months of emergency coverage.",
            )
        )
    else:
        months_covered = round(emergency_saved / essential_monthly_outflow, 1)
        ef_status = "healthy" if months_covered >= 6.0 else ("caution" if months_covered >= 3.0 else "needs_attention")
        indicators.append(
            ResilienceIndicator(
                name="Emergency Fund Coverage",
                value_display=f"{months_covered} months",
                numeric_value=months_covered,
                status=ef_status,
                formula=f"{emergency_saved:,.0f} / {essential_monthly_outflow:,.0f} = {months_covered} months",
                caveat="Counts savings recorded under Emergency Fund goals only; assumes those funds are held in liquid accounts.",
            )
        )

    return indicators
