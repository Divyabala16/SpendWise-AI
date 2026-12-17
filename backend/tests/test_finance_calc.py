"""Unit tests for deterministic Python financial calculations."""

from datetime import date, timedelta

import pytest

from app.models.schemas import AffordabilityRequest, EmiRequest, ProjectionRequest
from app.services.finance_calc import (
    apply_goal_contribution,
    calculate_emi_estimate,
    calculate_goal_plan,
    calculate_household_cashflow,
    calculate_projection_scenarios,
    calculate_resilience_indicators,
    evaluate_purchase_affordability,
)


def test_household_cashflow_excludes_private_and_unshared_member_entries() -> None:
    members = {
        "m1": {"id": "m1", "share_with_household": True},
        "m2": {"id": "m2", "share_with_household": False},
    }
    transactions = [
        {"member_id": "m1", "type": "income", "category": "Salary", "amount": 100000, "transaction_date": "2026-12-01", "is_private": False},
        {"member_id": "m1", "type": "expense", "category": "Groceries", "amount": 15000, "transaction_date": "2026-12-02", "is_private": False},
        {"member_id": "m1", "type": "expense", "category": "Personal", "amount": 9000, "transaction_date": "2026-12-03", "is_private": True},
        {"member_id": "m2", "type": "income", "category": "Freelance", "amount": 50000, "transaction_date": "2026-12-04", "is_private": False},
    ]
    bills = [
        {"amount": 3000, "frequency": "monthly", "status": "upcoming"},
        {"amount": 6000, "frequency": "quarterly", "status": "upcoming"},
        {"amount": 1500, "frequency": "monthly", "status": "paid"},
    ]
    loans = [
        {"emi_amount": 20000, "status": "active"},
        {"emi_amount": 5000, "status": "closed"},
    ]

    result = calculate_household_cashflow(transactions, bills, loans, members)

    assert result["confirmed_income"] == 100000.0
    assert result["recorded_expenses"] == 15000.0
    assert result["monthly_loan_emis"] == 20000.0
    assert result["upcoming_bill_commitments"] == 5000.0  # 3000 + 6000/3
    assert result["total_commitments"] == 25000.0
    assert result["available_balance"] == 60000.0  # 100000 - 15000 - 25000
    assert result["private_entries_excluded_count"] == 2


def test_goal_plan_and_custom_contribution() -> None:
    target_dt = date.today() + timedelta(days=150)
    updated_amt, new_status, plan = apply_goal_contribution(
        current_amount=40000.0,
        target_amount=100000.0,
        contribution_amount=12345.0,
        target_date=target_dt,
        as_of_date=date.today(),
    )
    assert updated_amt == 52345.0
    assert new_status == "active"
    assert plan.amount_remaining == 47655.0
    assert plan.progress_percent == 52.34 or plan.progress_percent == 52.35
    assert plan.months_remaining >= 4
    assert plan.estimated_monthly_saving_needed == round(47655.0 / plan.months_remaining, 2)

    with pytest.raises(ValueError):
        apply_goal_contribution(1000, 5000, 0, target_dt)


def test_emi_estimate_standard_and_zero_interest() -> None:
    emi = calculate_emi_estimate(
        EmiRequest(principal=120000, annual_interest_rate=12.0, tenure_months=12, monthly_saving_capacity=10000)
    )
    assert 10660 <= emi.estimated_monthly_emi <= 10665  # ~10661.85
    assert emi.total_interest > 0
    assert emi.save_first_comparison is not None
    assert emi.save_first_comparison["months_to_save_full_amount"] == 12

    zero_emi = calculate_emi_estimate(EmiRequest(principal=120000, annual_interest_rate=0.0, tenure_months=12))
    assert zero_emi.estimated_monthly_emi == 10000.0
    assert zero_emi.total_interest == 0.0


def test_purchase_affordability_with_safety_buffer() -> None:
    cashflow = {
        "confirmed_income": 120000.0,
        "recorded_expenses": 50000.0,
        "total_commitments": 20000.0,
        "available_balance": 50000.0,
    }
    resp = evaluate_purchase_affordability(
        AffordabilityRequest(
            item_name="Washing Machine",
            purchase_price=45000.0,
            upfront_cash_available=95000.0,
            safety_buffer_months=1.0,
            planned_monthly_goal_contribution=15000.0,
            loan_annual_interest_rate=14.0,
            loan_tenure_months=12,
        ),
        cashflow,
    )
    # Monthly outflow = 70,000 => buffer = 70,000 => usable cash = 25,000 => shortfall = 20,000
    assert resp.recommended_safety_buffer == 70000.0
    assert resp.usable_cash_after_buffer == 25000.0
    assert resp.can_afford_outright is False
    assert resp.shortfall_if_outright == 20000.0
    # Monthly net surplus = 50,000 - 15,000 = 35,000 => save-first in 1 month
    assert resp.months_to_save_first == 1


def test_projection_scenarios_one_and_ten_year() -> None:
    proj = calculate_projection_scenarios(
        ProjectionRequest(
            initial_savings=100000,
            monthly_contribution=10000,
            annual_contribution_step_up_pct=0,
            assumed_annual_return_pct=6.0,
            assumed_inflation_pct=5.0,
        )
    )
    assert proj.one_year.year == 1
    assert proj.ten_year.year == 10
    assert proj.one_year.total_contributed == 220000.0
    assert proj.one_year.estimated_nominal_value > proj.one_year.total_contributed
    assert proj.ten_year.estimated_real_value < proj.ten_year.estimated_nominal_value


def test_resilience_indicators_handle_empty_and_populated_data() -> None:
    empty_cf = {
        "confirmed_income": 0.0,
        "recorded_expenses": 0.0,
        "monthly_loan_emis": 0.0,
        "upcoming_bill_commitments": 0.0,
    }
    empty_ind = calculate_resilience_indicators(empty_cf, [])
    assert all(ind.status == "insufficient_data" for ind in empty_ind)

    pop_cf = {
        "confirmed_income": 100000.0,
        "recorded_expenses": 40000.0,
        "monthly_loan_emis": 20000.0,
        "upcoming_bill_commitments": 5000.0,
        "available_balance": 35000.0,
    }
    goals = [{"title": "Emergency Fund", "category": "Emergency Fund", "current_amount": 195000.0}]
    pop_ind = calculate_resilience_indicators(pop_cf, goals)
    assert pop_ind[0].numeric_value == 20.0
    assert pop_ind[1].numeric_value == 35.0
    assert pop_ind[2].numeric_value == 3.0  # 195000 / 65000
